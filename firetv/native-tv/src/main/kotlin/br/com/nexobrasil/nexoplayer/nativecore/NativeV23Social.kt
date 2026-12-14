package br.com.nexobrasil.nexoplayer.nativecore

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.animation.core.*
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.focusable
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusRequester
import androidx.compose.foundation.border
import kotlinx.coroutines.delay
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

// Local-first playlist; pending writes are scoped by account and station and retried on entry.
internal object NexoV23Top10 {
    private fun prefs(context:Context)=context.getSharedPreferences("nexo_v23_top10",Context.MODE_PRIVATE)
    private fun key(owner:String,user:String)="playlist:$owner:$user"
    private val mutex=kotlinx.coroutines.sync.Mutex()
    private val resolveMutex=kotlinx.coroutines.sync.Mutex()
    var revision by mutableIntStateOf(0);private set
    var mutationRevision by mutableIntStateOf(0);private set
    private fun rows(raw:String?):List<JSONObject>{val a=runCatching{JSONArray(raw?:"[]")}.getOrElse{JSONArray()};return (0 until a.length()).mapNotNull{a.optJSONObject(it)}}
    fun read(context:Context,owner:String,user:String):List<JSONObject>{
        if(owner.isBlank()||user.isBlank())return emptyList()
        return rows(prefs(context).getString(key(owner,user),"[]")).take(10)
    }
    internal fun songKey(song:JSONObject)=song.str("artista").trim().lowercase()+"\u001f"+song.str("titulo").ifBlank{song.str("musica")}.trim().lowercase()
    fun playable(song:JSONObject)=song.str("videoId").matches(Regex("[A-Za-z0-9_-]{11}"))
    fun contains(context:Context,owner:String,user:String,song:JSONObject)=read(context,owner,user).any{songKey(it)==songKey(song)}
    private fun queueKey(owner:String,user:String)=key(owner,user)+":pending"
    private fun pending(context:Context,owner:String,user:String)=rows(prefs(context).getString(queueKey(owner,user),"[]"))
    private fun op(action:String,song:JSONObject)=JSONObject().put("action",action).put("song",song).put("opId",java.util.UUID.randomUUID().toString())
    private fun save(context:Context,owner:String,user:String,items:List<JSONObject>,ops:List<JSONObject>){
        val p=prefs(context);val next=JSONArray(items.take(10)).toString();val pending=JSONArray(ops).toString()
        val changed=p.getString(key(owner,user),"[]")!=next
        p.edit().putString(key(owner,user),next).putString(queueKey(owner,user),pending).apply()
        if(changed)revision++
    }
    fun add(context:Context,owner:String,user:String,song:JSONObject):String {
        val title=song.str("titulo").ifBlank{song.str("musica")};val artist=song.str("artista")
        if(owner.isBlank()||user.isBlank()||title.isBlank()||artist.isBlank())return "Música indisponível."
        val previous=read(context,owner,user)
        if(previous.any{songKey(it)==songKey(song)})return "Já está no seu Top 10."
        val evicted=if(previous.size>=10)previous.first() else null
        val item=JSONObject(song.toString()).put("title",title).put("videoId","")
        save(context,owner,user,(previous+item).takeLast(10),pending(context,owner,user)+listOfNotNull(evicted?.let{op("remove",it)})+op("add",item))
        mutationRevision++
        return "Adicionada ao seu Top 10!"
    }
    fun remove(context:Context,owner:String,user:String,song:JSONObject){
        save(context,owner,user,read(context,owner,user).filterNot{songKey(it)==songKey(song)},pending(context,owner,user)+op("remove",song))
        mutationRevision++
    }
    // Overlay writes made while a request was in flight instead of replacing newer local selections.
    private fun overlay(remote:List<JSONObject>,ops:List<JSONObject>):List<JSONObject>{
        val result=remote.toMutableList()
        for(o in ops){val item=o.optJSONObject("song")?:continue;val k=songKey(item);val i=result.indexOfFirst{songKey(it)==k}
            when(o.str("action")){"add"->if(i<0)result.add(item);"remove"->if(i>=0)result.removeAt(i);"link"->if(i>=0)result[i]=JSONObject(result[i].toString()).put("videoId",item.str("videoId"))}}
        return result.take(10)
    }
    suspend fun sync(context:Context,services:NativeServices,owner:String,user:String,resolve:Boolean=true){
        if(owner.isBlank()||user.isBlank())return
        mutex.lock()
        try{
            val p=prefs(context);val migrated=key(owner,user)+":v24_migrated"
            if(!p.getBoolean(migrated,false)){
                val ops=pending(context,owner,user).toMutableList()
                for(item in read(context,owner,user))if(ops.none{it.optJSONObject("song")?.let{songKey(it)}==songKey(item)}){ops.add(op("add",item));if(playable(item))ops.add(op("link",item))}
                save(context,owner,user,read(context,owner,user),ops);p.edit().putBoolean(migrated,true).apply()
            }
            var remote=services.v24Top10List(owner,user)
            for(operation in pending(context,owner,user)){
                val song=operation.optJSONObject("song")?:continue
                remote=services.v24Top10Mutate(owner,user,operation.str("action"),song)
                val left=pending(context,owner,user).filterNot{it.str("opId")==operation.str("opId")}
                save(context,owner,user,overlay(remote,left),left)
            }
            val left=pending(context,owner,user)
            save(context,owner,user,overlay(remote,left),left)
        }finally{mutex.unlock()}
        if(resolve)resolveMissing(context,services,owner,user)
    }
    suspend fun resolveMissing(context:Context,services:NativeServices,owner:String,user:String){
        if(owner.isBlank()||user.isBlank()||!resolveMutex.tryLock())return
        try{
            for(song in read(context,owner,user).filterNot{playable(it)}){
                if(!contains(context,owner,user,song))continue
                val match=try{services.v23FindClip(song.str("artista"),song.str("titulo").ifBlank{song.str("musica")})}catch(e:CancellationException){throw e}catch(_:Exception){null}
                if(match==null||!playable(match))continue
                mutex.lock()
                try{
                    val current=read(context,owner,user).firstOrNull{songKey(it)==songKey(song)}
                    if(current!=null&&!playable(current)){
                        val linked=JSONObject(current.toString()).put("videoId",match.str("videoId"))
                        val fresh=services.v24Top10Mutate(owner,user,"link",linked)
                        val remaining=pending(context,owner,user)
                        save(context,owner,user,overlay(fresh,remaining),remaining)
                    }
                }finally{mutex.unlock()}
                delay(120L)
            }
        }finally{resolveMutex.unlock()}
    }
}

@Composable internal fun NativeV25RankingPrivacy(u:TvUnits,services:NativeServices,owner:String?,user:String,onChanged:()->Unit={},modifier:Modifier=Modifier){
    if(owner.isNullOrBlank()||user.isBlank())return
    var hidden by remember(owner,user){mutableStateOf<Boolean?>(null)}
    var busy by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    LaunchedEffect(owner,user){try{hidden=services.v25RankingHidden(owner)}catch(e:CancellationException){throw e}catch(_:Exception){}}
    hidden?.let{h->GlassButton(u,if(h)"Mostrar meu perfil no ranking" else "Ocultar meu perfil do ranking",modifier.height(u.space(52)),enabled=!busy){busy=true;scope.launch{try{services.v25SetRankingHidden(owner,!h);hidden=!h;onChanged()}catch(e:CancellationException){throw e}catch(_:Exception){}finally{busy=false}}}}
}

@Composable internal fun NativeV23Ranking(u:TvUnits,services:NativeServices,owner:String?,user:String,ownAvatar:Any?=null,privacyRevision:Int=0,privacyFocus:androidx.compose.ui.focus.FocusRequester=androidx.compose.ui.focus.FocusRequester.Default){
    if(owner.isNullOrBlank()||user.isBlank()){Copy("Entre com sua conta para ver o ranking.",u,23);return}
    val scope=rememberCoroutineScope()
    val list=rememberLazyListState()
    val ownFocus=remember{androidx.compose.ui.focus.FocusRequester()}
    var ranking by remember(owner,user){mutableStateOf(services.v27CachedRows("ranking:$owner:$user")?:emptyList())}
    var friendRows by remember(owner,user){mutableStateOf(services.v27CachedRows("friends:$owner:${services.v27CachedProfile(owner,user)}")?:emptyList())}
    var own by remember(owner,user){mutableStateOf(services.v27CachedProfile(owner,user))}
    var status by remember(owner,user){mutableStateOf(if(ranking.isEmpty())"Carregando ranking…" else "")}
    var busy by remember{mutableStateOf(false)}
    var positioned by remember(owner,user){mutableStateOf(false)}
    suspend fun refresh(){
        own=services.friendProfileId(owner,user)
        ranking=services.v23Ranking(owner)
        if(own.isNotBlank())friendRows=services.friends(owner,own)
        status=if(ranking.isEmpty())"Nenhum ouvinte no ranking." else ""
    }
    LaunchedEffect(owner,user,privacyRevision){positioned=false;try{refresh()}catch(e:CancellationException){throw e}catch(_:Exception){status="Não foi possível carregar o ranking. Reabra a aba para tentar novamente."}}
    LaunchedEffect(ranking,own){
        val index=ranking.indexOfFirst{it.str("profile_id")==own}
        if(!positioned&&own.isNotBlank()&&ranking.isNotEmpty()){
            positioned=true
            if(index<0){withFrameNanos{};runCatching{privacyFocus.requestFocus()}}else{withFrameNanos{};val first=(index-2).coerceAtLeast(0);list.animateScrollToItem(first);withFrameNanos{};val info=list.layoutInfo;val row=info.visibleItemsInfo.firstOrNull{it.index==index};if(row!=null){val delta=row.offset+row.size/2-(info.viewportStartOffset+info.viewportEndOffset)/2;list.animateScrollBy(delta.toFloat(),tween(380,easing=FastOutSlowInEasing))};withFrameNanos{};runCatching{ownFocus.requestFocus()}}
        }
    }
    Row(Modifier.fillMaxWidth().padding(horizontal=u.space(15)),horizontalArrangement=Arrangement.spacedBy(u.space(20)),verticalAlignment=Alignment.CenterVertically){Copy("Posição",u,20,600,Modifier.width(u.space(125)));Copy("Ouvinte",u,20,600,Modifier.weight(1f));Copy("Moedas",u,20,600,Modifier.width(u.space(145)));Copy("Amigos",u,20,600,Modifier.width(u.space(260)))}
    if(status.isNotBlank())Copy(status,u,22,400,lines=3)
    LazyColumn(Modifier.fillMaxWidth().height(u.space(550)),state=list,verticalArrangement=Arrangement.spacedBy(u.space(8)),contentPadding=PaddingValues(vertical=u.space(5))){
      itemsIndexed(ranking,key={_,row->row.str("profile_id")}){index,row->
        val id=row.str("profile_id")
        val relationship=friendRows.firstOrNull{it.str("requester_id")==id||it.str("recipient_id")==id}
        var focused by remember{mutableStateOf(false)}
        Row(Modifier.fillMaxWidth().then(if(own==id)Modifier.focusRequester(ownFocus)else Modifier).onFocusChanged{focused=it.hasFocus}.r27FocusRing(u,focused,20).border(u.space(2),if(own==id)Color(0xFFFFD25A).copy(alpha=.65f) else Color.Transparent,u.round(20)).background(Color.Black.copy(alpha=if(own==id).55f else .30f),u.round(20)).focusable().padding(u.space(15)),horizontalArrangement=Arrangement.spacedBy(u.space(20)),verticalAlignment=Alignment.CenterVertically){
            Copy("${index+1}º",u,27,700,Modifier.width(u.space(125)))
            Row(Modifier.weight(1f),horizontalArrangement=Arrangement.spacedBy(u.space(15)),verticalAlignment=Alignment.CenterVertically){NativeAvatarImage(if(own==id&&ownAvatar!=null)ownAvatar else nativeProfileAvatar(row.str("avatar_url")),Modifier.size(u.space(65)).clip(CircleShape));Copy(row.str("nome").ifBlank{"Ouvinte"},u,25,600,lines=2)}
            Row(Modifier.width(u.space(145)),horizontalArrangement=Arrangement.spacedBy(u.space(7)),verticalAlignment=Alignment.CenterVertically){NativeV22Coin(u,Modifier.size(u.space(34)));Copy(nativePointsLabel(row.optDouble("points",0.0)),u,23,600)}
            GlassButton(u,when{own==id->"Você";relationship?.str("status")=="accepted"->"Amigos";relationship!=null->"Solicitação pendente";else->"Adicionar amigo"},Modifier.width(u.space(260)).height(u.space(50)),enabled=!busy&&own.isNotBlank()&&id.isNotBlank()&&id!=own&&relationship==null){busy=true;scope.launch{try{services.v23SendFriend(owner,user,id);friendRows=services.friends(owner,own);status="Solicitação enviada."}catch(e:CancellationException){throw e}catch(_:Exception){status="Não foi possível enviar a solicitação."}finally{busy=false}}}
        }
      }
    }
}
// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V27_20261203

// NEXO_LOCAL_V31_20261203
