package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.unit.IntSize

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.focusable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.draw.clip
import androidx.compose.animation.Crossfade
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.core.tween
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import java.util.UUID
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter

private val nativeQrCache=android.util.LruCache<String,android.graphics.Bitmap>(20)
internal fun nativeQrBitmap(value:String,compact:Boolean):android.graphics.Bitmap{
    val key=(if(compact)"compact:" else "full:")+value
    nativeQrCache.get(key)?.let{return it}
    val matrix=if(compact)QRCodeWriter().encode(value,BarcodeFormat.QR_CODE,1,1,mapOf(com.google.zxing.EncodeHintType.MARGIN to 4,com.google.zxing.EncodeHintType.ERROR_CORRECTION to com.google.zxing.qrcode.decoder.ErrorCorrectionLevel.M))else QRCodeWriter().encode(value,BarcodeFormat.QR_CODE,256,256)
    val pixels=IntArray(matrix.width*matrix.height){i->if(matrix[i%matrix.width,i/matrix.width])android.graphics.Color.BLACK else android.graphics.Color.WHITE}
    return android.graphics.Bitmap.createBitmap(pixels,matrix.width,matrix.height,android.graphics.Bitmap.Config.ARGB_8888).also{nativeQrCache.put(key,it)}
}
@Composable internal fun NativeQr(value:String,modifier:Modifier,compact:Boolean=false){
    val bitmap=remember(value,compact){nativeQrBitmap(value,compact).asImageBitmap()}
    Canvas(modifier.background(Color.White)){
        val edge=minOf(size.width,size.height).toInt().coerceAtLeast(1)
        drawImage(bitmap,dstSize=IntSize(edge,edge),filterQuality=FilterQuality.None)
    }
}
@Composable internal fun NativePairPanel(u:TvUnits,services:NativeServices,onClose:()->Unit,onAccount:(JSONObject)->Unit,accent:Color){
    var attempt by remember{mutableIntStateOf(0)}
    var pair by remember{mutableStateOf<NativeServices.Pair?>(null)}
    var message by remember{mutableStateOf("Gerando código seguro...")}
    var loading by remember{mutableStateOf(true)}
    var deadline by remember{mutableLongStateOf(0L)}
    var remaining by remember{mutableIntStateOf(0)}
    val focus=remember{FocusRequester()}
    LaunchedEffect(attempt){
        pair=null;loading=true;deadline=0;remaining=0;message="Gerando código seguro..."
        try{val p=services.newPair();deadline=android.os.SystemClock.elapsedRealtime()+p.ttlMs;remaining=((p.ttlMs+999)/1000).toInt();pair=p;loading=false;message="Escaneie o QR Code ou insira o código no seu dispositivo."
            while(android.os.SystemClock.elapsedRealtime()<deadline){val account=services.pollPair(p);if(account!=null){onAccount(account);return@LaunchedEffect};delay(2000L)}
            pair=null;message="Código expirado. Gere outro."
        }catch(e:CancellationException){throw e}catch(e:Exception){pair=null;message="Não foi possível conectar. Gere outro código.";android.util.Log.w("NexoPair",e.javaClass.simpleName)}finally{loading=false}
    }
    LaunchedEffect(deadline){if(deadline>0)while(true){remaining=((deadline-android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0L)+999L).div(1000L).toInt();if(remaining==0)break;delay(200L)}}
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.64f)),contentAlignment=Alignment.Center){
        Column(Modifier.width(u.space(1000)).background(Brush.linearGradient(listOf(androidx.compose.ui.graphics.lerp(Color.Black,accent,.36f),Color(0xFF171417))),u.round(28)).border(u.space(1),Color.White.copy(alpha=.25f),u.round(28)).padding(u.space(35)),verticalArrangement=Arrangement.spacedBy(u.space(24))){
            Row(Modifier.fillMaxWidth().height(u.space(72)),verticalAlignment=Alignment.CenterVertically){Artwork(if(BuildConfig.STATION_SLUG=="positivafm")R.drawable.splash_positiva else R.drawable.splash_interativa,Modifier.size(u.space(100),u.space(72)));Copy("Entre com sua conta",u,36,700,Modifier.weight(1f),align=TextAlign.Center);GlassButton(u,"",Modifier.size(u.space(48)).focusRequester(focus),icon="left",onClick=onClose)}
            Box(Modifier.fillMaxWidth().height(u.space(355)),contentAlignment=Alignment.Center){val p=pair;if(loading){Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(18))){NativeSpinner(u,Modifier.size(u.space(64)));Copy(message,u,23,400)}}else if(p!=null&&remaining>0){Row(Modifier.fillMaxSize(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(30))){NativeQr("https://housemix.nexobrasil.net/"+BuildConfig.STATION_SLUG+"/pair?code="+p.code,Modifier.size(u.space(350)).clip(u.round(14)));Box(Modifier.width(u.space(1)).height(u.space(300)).background(Color.White.copy(alpha=.25f)));Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(17))){Copy("Código de acesso",u,27,600);Box(Modifier.fillMaxWidth().height(u.space(100)).background(Brush.linearGradient(listOf(accent,androidx.compose.ui.graphics.lerp(accent,Color.Black,.35f))),u.round(18)),contentAlignment=Alignment.Center){Copy(p.displayCode,u,72,700)};Copy(message,u,23,400,lines=4)}}}else Copy(if(remaining==0&&p!=null)"Código expirado. Gere outro." else message,u,25,400,lines=3,align=TextAlign.Center)}
            Box(Modifier.fillMaxWidth().height(u.space(1)).background(Color.White.copy(alpha=.22f)))
            Row(Modifier.fillMaxWidth().height(u.space(65)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.SpaceBetween){Copy(if(pair!=null)"%02d:%02d".format(remaining/60,remaining%60) else "--:--",u,32,600);GlassButton(u,"Novo código",Modifier.height(u.space(58)),accent=accent,enabled=!loading){attempt++}}
        }
    }
    LaunchedEffect(Unit){withFrameNanos{};runCatching{focus.requestFocus()}}
}
@Composable internal fun NativeLike(u:TvUnits,services:NativeServices,account:JSONObject?,owner:String,title:String,artist:String,cover:String,modifier:Modifier,buttonModifier:Modifier=Modifier,videoStyle:Boolean=false,enabled:Boolean=true,accent:Color=Color(0xFFF20D0F)){
    val user=account.str("id")
    val nexoV8Login=LocalNexoV8GuestLogin.current
    val rewards=LocalNexoRewards.current
    val songKey=listOf(owner,user,title,artist).joinToString("|")
    var localLiked by remember(songKey){mutableStateOf(services.v27CachedRows("likes:$owner:$user")?.any{it.str("titulo").equals(title,true)&&it.str("artista").equals(artist,true)}==true)}
    val liked=rewards?.v31Likes?.get(songKey)?:localLiked
    fun setLiked(value:Boolean){localLiked=value;rewards?.v31Likes?.set(songKey,value)}
    var busy by remember(user,title,artist){mutableStateOf(false)}
    var msg by remember(user,title,artist){mutableStateOf("")}
    val scope=rememberCoroutineScope()
    LaunchedEffect(owner,user,title,artist){if(owner.isNotBlank()&&user.isNotBlank())try{val remote=services.liked(owner,user,title,artist);if(rewards?.v31Pending?.containsKey(songKey)!=true)setLiked(remote)}catch(e:CancellationException){throw e}catch(_:Exception){}}
    var focused by remember{mutableStateOf(false)}
    val controlsEnabled=LocalControlsEnabled.current
    val active=controlsEnabled&&enabled&&owner.isNotBlank()&&!title.equals("Ao vivo",true)&&title.isNotBlank()&&artist.isNotBlank()&&!title.contains("intervalo",true)
    fun toggleNow(){
        if(busy||rewards?.v31Pending?.isNotEmpty()==true)return
        if(user.isBlank()){if(nexoV8Login!=null)nexoV8Login()else msg=NEXO_V8_LOGIN;return}
        val before=liked;val previousTotal=rewards?.total;val wanted=!before;busy=true;setLiked(wanted);msg="";rewards?.v31Pending?.set(songKey,true)
        rewards?.v31Preview(if(wanted)1.0 else -1.0,if(videoStyle)218f else 320f,if(videoStyle)539f else 516f)
        (rewards?.v31Scope?:scope).launch{try{val confirmed=services.v31SetLike(owner,user,title,artist,cover,wanted);setLiked(confirmed);rewards?.read()}catch(e:CancellationException){throw e}catch(_:Exception){setLiked(before);msg="Não foi possível salvar.";rewards?.v31Rollback(previousTotal);rewards?.read()}finally{busy=false;rewards?.v31Pending?.remove(songKey)}}
    }
    if(videoStyle){
        val focusZoom by androidx.compose.animation.core.animateFloatAsState(if(focused&&active)1.05f else 1f,tween(300),label="videoMusicZoom")
        Row(modifier.then(buttonModifier).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}.graphicsLayer{scaleX=focusZoom;scaleY=focusZoom}.drawBehind{if(focused&&active){val g=u.space(8).toPx();drawRoundRect(Color.White,Offset(-g,-g),Size(size.width+2*g,size.height+2*g),androidx.compose.ui.geometry.CornerRadius(u.space(28).toPx()),style=Stroke(u.space(2).toPx()))}}.clip(u.round(20)).background(glass).clickable(enabled=active){toggleNow()}.padding(u.space(12)),verticalAlignment=Alignment.CenterVertically){
            Artwork(safeImage(cover),Modifier.size(u.space(144)).clip(u.round(22)),scale=ContentScale.Crop)
            Spacer(Modifier.width(u.space(18)));Column(Modifier.weight(1f)){Copy("tocando",u,18,700,color=accent);NativeTrackText(u,title,artist,40,29,u.space(2));if(msg.isNotBlank())Copy(msg,u,17)};Spacer(Modifier.width(u.space(14)));FlatHeart(liked,Modifier.size(u.space(38)));Spacer(Modifier.width(u.space(14)))
        };return
    }
    Box(modifier.then(buttonModifier).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}
        .drawBehind{if(focused){val g=u.space(6).toPx();drawRoundRect(Color.White,androidx.compose.ui.geometry.Offset(-g,-g),androidx.compose.ui.geometry.Size(size.width+2*g,size.height+2*g),androidx.compose.ui.geometry.CornerRadius(u.space(42).toPx()),style=androidx.compose.ui.graphics.drawscope.Stroke(u.space(3).toPx()))}}
        .clip(u.round(36)).background(glass)
        .clickable(enabled=active){toggleNow()}.semantics{contentDescription=if(liked)"Remover curtida" else "Curtir música"},contentAlignment=Alignment.Center){
        Crossfade(cover,modifier=Modifier.fillMaxSize(),animationSpec=tween(350),label="audioCover"){url->
            Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){if(url.isNotBlank())Artwork(safeImage(url),Modifier.fillMaxSize(),scale=ContentScale.Crop)else Symbol("music",Modifier.size(u.space(100)))}
        }
        Box(Modifier.size(u.space(70)).background(Color.Black.copy(alpha=.48f),CircleShape),contentAlignment=Alignment.Center){FlatHeart(liked,Modifier.size(u.space(40)))}
        if(msg.isNotBlank())Copy(msg,u,18,500,Modifier.align(Alignment.BottomCenter).background(Color.Black.copy(alpha=.7f),u.round(10)).padding(u.space(10)),lines=2)
    }
}
@Composable internal fun NativeCommunity(u:TvUnits,panel:String,owner:String,services:NativeServices,account:JSONObject?,chatAds:List<JSONObject> = emptyList(),accent:Color=Color.White,emptyFocus:FocusRequester=remember{FocusRequester()},chatHelp:Int=0){
    val rewards=LocalNexoRewards.current
    val scope=rememberCoroutineScope()
    val focus=remember{FocusRequester()}
    var msg by remember(panel){mutableStateOf("Carregando...")}
    var row by remember(panel){mutableStateOf<JSONObject?>(null)}
    var voted by remember(panel){mutableIntStateOf(-1)}
    val localPoll = panel=="poll" && services.localListenerVotes
    val localBattle = panel=="battle" && services.localListenerVotes
    val localQuiz = panel=="quiz" && services.localListenerVotes
    val localActivity = localPoll || localBattle || localQuiz
    val localOperations=remember(owner,account.str("id")){mutableMapOf<Pair<String,Int>,String>()}
    val localConfirmed=remember(owner,account.str("id")){mutableMapOf<String,Int>()}
    var editing by remember(panel){mutableStateOf(false)}
    val changeVoteFocus=remember{FocusRequester()}
    LaunchedEffect(row?.str("id")){editing=false}
    var busy by remember(panel){mutableStateOf(false)}
    var quizResult by remember(owner,panel){mutableStateOf<JSONObject?>(null)}
    var quizOpen by remember(owner,panel){mutableStateOf(false)}
    var fetchingResult by remember(owner,panel){mutableStateOf(false)}
    var counts by remember(panel){mutableStateOf<org.json.JSONArray?>(null)}
    var messages by remember(panel){mutableStateOf<List<JSONObject>>(emptyList())}
    var qr by remember(panel){mutableStateOf(false)}
    val context=LocalContext.current
    val device=remember{val prefs=context.getSharedPreferences("native_tv_settings",0);prefs.getString("chat_device",null)?:UUID.randomUUID().toString().also{prefs.edit().putString("chat_device",it).apply()}}
    LaunchedEffect(panel,owner,account.str("id")){
        while(true){
            try{
                when(panel){
                    "poll"->{val p=services.polls(owner).firstOrNull();row=p
                        if(p!=null&&localPoll){
                            if(!busy)voted=if(account==null)-1 else localConfirmed[p.str("id")]?:p.optInt("localMyChoice",-1)
                            counts=p.optJSONArray("localCounts")
                        }else if(p!=null){if(account!=null&&!busy)voted=(services.rpc("get_player_poll_vote",JSONObject().put("p_poll_id",p.str("id")),true) as? Number)?.toInt()?:-1
                            counts=(services.rpc("get_player_poll_results",JSONObject().put("p_poll_id",p.str("id"))) as? JSONObject)?.optJSONArray("counts")}
                        msg=if(p==null)"Opa, a gente não tem nenhuma enquete agora, volte depois." else ""}
                    "battle"->{
                        val result=if(localBattle)services.localListenerPoll(owner,"battle")
                            else services.rpc("nexo_tv_active_battle_v24",JSONObject().put("p_radio_id",owner),account!=null) as? JSONObject
                        row=result?.takeIf{it.str("id").isNotBlank()}
                        if(!busy)voted=if(localBattle) {
                            val choice=row?.let{localConfirmed[it.str("id")]?:it.optInt("localMyChoice",-1)}?:-1
                            if(account!=null&&choice in 0..1)choice+1 else -1
                        } else row?.optInt("my_vote",-1)?:-1
                        msg=if(row==null)"Opa, a gente não tem nenhuma batalha musical agora, volte depois." else if(row?.optBoolean("voting_available",true)==false)"Votação indisponível: resultado anterior sem votos individuais." else ""
                    }
                    "quiz"->{
                        val active=services.localListenerPoll(owner,"quiz")
                        quizOpen=active!=null
                        if(active!=null){
                            row=active
                            if(!busy)voted=if(account==null)-1 else localConfirmed[active.str("id")]?:active.optInt("localMyChoice",-1)
                            counts=active.optJSONArray("localCounts")
                        }
                        if(row==null)msg="Opa, a gente não tem nenhum quiz agora, volte depois."
                        else if(msg.startsWith("Carregando"))msg=""
                    }
                    "chat"->{messages=services.chat(owner);msg=if(messages.isEmpty())"Aguardando mensagens dos ouvintes." else ""}
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){msg="Não foi possível carregar. Tentando novamente."}
            delay(if(panel=="chat")5000 else 15000)
        }
    }
    Column(Modifier.fillMaxSize(),horizontalAlignment=Alignment.CenterHorizontally){
    if(panel=="chat"){
        val listState=rememberLazyListState();val qrBack=remember{FocusRequester()}
        val chatRows=remember(messages,chatAds){nativeChatRows(messages,chatAds)}
        var chatFocused by remember{mutableStateOf(false)}
        val chatInteraction=remember{MutableInteractionSource()}
        val chatHovered by chatInteraction.collectIsHoveredAsState()
        var dots by remember{mutableIntStateOf(1)}
        LaunchedEffect(messages.isEmpty(),msg){if(messages.isEmpty()&&msg.startsWith("Aguardando"))while(true){delay(400);dots=dots%3+1}}
        LaunchedEffect(messages.lastOrNull()?.str("id"),chatRows.size){if(chatRows.isNotEmpty())listState.animateScrollToItem(chatRows.lastIndex)}
        LaunchedEffect(qr){if(qr){withFrameNanos{};runCatching{qrBack.requestFocus()}}}
        BackHandler(qr){qr=false}
        Box(Modifier.fillMaxWidth().weight(1f).background(Color.Black.copy(alpha=.20f),u.round(16))){
            LazyColumn(Modifier.fillMaxSize().padding(u.space(10)),state=listState,verticalArrangement=Arrangement.spacedBy(u.space(10))){
                itemsIndexed(chatRows,key={index,row->row.key}){_,entry->val m=entry.media;if(entry.ad)NativeInteractionBanner(u,m,interactive=false)else Column(Modifier.fillMaxWidth().background(Color.White.copy(alpha=.08f),u.round(12)).padding(u.space(8))){Copy(m.str("nome"),u,19,600);Copy(m.str("message"),u,19,400,lines=5)}}
            }
            if(messages.isEmpty()&&msg.startsWith("Aguardando")&&!qr)Box(Modifier.align(Alignment.Center).background(Color.Black.copy(alpha=.36f),u.round(14)).padding(horizontal=u.space(16),vertical=u.space(14))){Copy("Aguardando mensagens dos ouvintes"+".".repeat(dots)+" ".repeat(3-dots),u,19,300,lines=2,align=TextAlign.Center)}
            if(qr)Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.58f),u.round(16)),contentAlignment=Alignment.Center){
                Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(24))){
                    NativeQr("https://housemix.nexobrasil.net/"+BuildConfig.STATION_SLUG+"/pair?mode=chat&radio="+owner,Modifier.size(u.space(225)).clip(u.round(14)),compact=true)
                    GlassButton(u,"",Modifier.size(u.space(54)).focusRequester(qrBack),icon="left"){qr=false}
                }
            }
        }
        var inviteVisible by remember{mutableStateOf(true)}
        LaunchedEffect(chatHelp){inviteVisible=true;delay(5000);inviteVisible=false}
        AnimatedVisibility(inviteVisible&&!qr,enter=fadeIn(tween(250))+expandVertically(tween(300)),exit=fadeOut(tween(250))+shrinkVertically(tween(300))){
            Box(Modifier.fillMaxWidth().padding(top=u.space(12)),contentAlignment=Alignment.Center){
                Row(Modifier.height(u.space(48)).clip(u.round(24)).background(Color.White.copy(alpha=.12f)).padding(horizontal=u.space(12)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.Center){
                    Symbol("chat",Modifier.size(u.space(24)));Spacer(Modifier.width(u.space(9)));Copy("Participe do chat pelo celular!",u,18,400,lines=1,align=TextAlign.Center)
                }
            }
        }

    }else{
        val poll=panel=="poll"||localQuiz
        Spacer(Modifier.height(u.space(if(poll)4 else 12)))
        val item=row
        if(item!=null){
            val voteScroll=rememberScrollState()
            LaunchedEffect(item.str("id")){voteScroll.scrollTo(0)}
            Column(Modifier.weight(1f,fill=true).fillMaxWidth().clipToBounds().verticalScroll(voteScroll).padding(horizontal=u.space(6),vertical=u.space(8)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(if(poll)6 else 18))){
            if (localPoll && item.str("localCover").isNotEmpty()) {
                Artwork(safeImage(item.str("localCover")), Modifier.fillMaxWidth().height(u.space(132)), scale=ContentScale.Fit)
            }
            if(poll){val question=item.str("pergunta");val font=when{question.length>180->20;question.length>110->24;else->27};androidx.tv.material3.Text(question,style=u.referenceText(font,600).copy(lineHeight=u.text(font*1.15f)),color=Color.White,modifier=Modifier.fillMaxWidth(),maxLines=Int.MAX_VALUE)} else Copy("Quem merece ganhar essa batalha?",u,20,500,lines=2,align=TextAlign.Center)
            Spacer(Modifier.height(u.space(if(poll)18 else 10)))
            val answers=if(poll)(1..item.optInt("localChoiceCount",4)).map{item.str("resposta"+it)} else (1..2).map{item.str("artista"+it+"_musica")+" — "+item.str("artista"+it+"_nome")}
            val votingAvailable=if(localQuiz)quizOpen else poll||item.optBoolean("voting_available",true)
            // Changing a vote updates the existing row atomically; never delete it first.
            val firstAnswer=answers.indexOfFirst{it.isNotBlank()}
            fun submit(choice:Int){
                        if(busy||!votingAvailable||voted>=0&&!editing)return
                        if(account==null){msg="Conecte sua conta Google para votar."}
                        else{busy=true;scope.launch{
                            try{
                                if(localActivity){
                                    val id=item.str("id")
                                    val index=if(localBattle)choice-1 else choice
                                    val operation=localOperations.getOrPut(id to index){UUID.randomUUID().toString()}
                                    services.submitLocalListenerVote(id,index,operation)
                                    localConfirmed[id]=index
                                    voted=choice;editing=false;msg="Voto registrado."
                                    try{
                                        val updated=services.localListenerPoll(owner,panel)
                                        if(updated!=null&&updated.str("id")==id){
                                            if(localBattle)row=updated else counts=updated.optJSONArray("localCounts")
                                        }
                                    }catch(e:CancellationException){throw e}catch(_:Exception){}
                                    return@launch
                                }
                                val before=rewards?.read()
                                val args=JSONObject().put(if(poll)"p_poll_id" else "p_battle_id",item.str("id")).put(if(poll)"p_answer_index" else "p_choice",choice)
                                val r=services.rpc(if(poll)"submit_player_poll_vote" else "nexo_tv_vote_battle_v24",args,true) as? JSONObject
                                if(r==null||!r.optBoolean("ok")){
                                    val reason=r?.optString("reason").orEmpty()
                                    android.util.Log.w("NexoVote","RPC rejected: "+reason)
                                    msg=when(reason){"legacy_results_require_migration"->"Votação indisponível: resultado anterior sem votos individuais.";"battle_closed","poll_closed"->"A votação já foi encerrada.";"login_required"->"Conecte sua conta Google para votar.";else->"Não foi possível registrar o voto. Tente novamente."}
                                    return@launch
                                }
                                if(poll)check(r.optInt("answer_index",-1)==choice)
                                voted=choice;editing=false;msg=""
                                if(!poll&&r.has("p1")&&r.has("p2"))row=JSONObject(item.toString()).put("my_vote",choice).put("artista1_porcentagem",r.optDouble("p1")).put("artista2_porcentagem",r.optDouble("p2"))
                                try{if(poll)counts=(services.rpc("get_player_poll_results",JSONObject().put("p_poll_id",item.str("id"))) as? JSONObject)?.optJSONArray("counts");rewards?.confirm(before,1580f,490f)}catch(e:CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoVote","Voto salvo; atualização de resultados pendente",e)}
                            }catch(e:CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoVote","Falha RPC",e);msg=if(localActivity&&e.message=="Pareie novamente a conta para votar.") e.message.orEmpty() else "Não foi possível registrar o voto. Tente novamente."}finally{busy=false}
                        }}
            }
            Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(10))){
                if(poll)answers.forEachIndexed{i,answer->
                    if(answer.isNotBlank()){
                        val result=counts?.optInt(i)?.let{" · "+it+" votos"}.orEmpty()
                        NativePollAnswer(u,answer+result,answer,('A'+i).toString(),accent,Modifier.fillMaxWidth().heightIn(min=u.space(66)).then(if(i==voted||i==firstAnswer&&voted<0)Modifier.focusRequester(focus)else Modifier),enabled=!busy&&votingAvailable,selected=voted==i){if(voted<0||editing)submit(i)}
                    }
                }else Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(u.space(18))){
                    (1..2).forEach{choice->
                        var focused by remember{mutableStateOf(false)}
                        val enabled=!busy;val shape=u.round(24)
                        Box(Modifier.fillMaxWidth().height(u.space(155)).then(if((choice==voted||voted<0&&choice==1)&&enabled)Modifier.focusRequester(focus)else Modifier).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=enabled}.drawBehind{if(focused){val g=u.space(4).toPx();drawRoundRect(Color.White,Offset(-g,-g),Size(size.width+2*g,size.height+2*g),androidx.compose.ui.geometry.CornerRadius(u.space(28).toPx()),style=Stroke(u.space(2).toPx()))}}.border(u.space(if(voted==choice)3 else 0),if(voted==choice)accent else Color.Transparent,shape).clip(shape).background(Color(0xFF242529)).clickable(interactionSource=remember{MutableInteractionSource()},indication=null,enabled=enabled){if(voted<0||editing)submit(choice)}){
                            Row(Modifier.fillMaxSize().padding(u.space(10)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(14))){
                                Artwork(safeImage(item.str("artista"+choice+"_imagem")),Modifier.size(u.space(132)).clip(u.round(15)),scale=ContentScale.Crop)
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(6))){
                                    Copy(item.str("artista"+choice+"_musica"),u,22,700,lines=2)
                                    Copy(item.str("artista"+choice+"_nome"),u,19,500,lines=2)
                                    val percent=item.optDouble("artista"+choice+"_porcentagem",Double.NaN)
                                    if(percent.isFinite()){val pct=percent.coerceIn(0.0,100.0);Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(8))){Box(Modifier.weight(1f).height(u.space(6)).clip(CircleShape).background(Color.White.copy(alpha=.16f))){Box(Modifier.fillMaxWidth((pct/100).toFloat()).fillMaxHeight().background(accent))};Copy(pct.toInt().toString()+"%",u,18,600)}}
                                    if(voted==choice)Copy("✓ Seu voto",u,15,500,color=accent)
                                }
                            }
                        }
                    }
                }
            }
            if(localQuiz){
                val result=quizResult?.takeIf{it.str("id")==item.str("id")}
                if(result!=null){
                    Copy("Resposta correta",u,20,700)
                    Copy(result.str("answer"),u,22,600)
                    result.str("image").takeIf{it.isNotEmpty()}?.let{
                        Artwork(safeImage(it),Modifier.fillMaxWidth().height(u.space(132)),scale=ContentScale.Fit)
                    }
                }else GlassButton(u,if(fetchingResult)"Consultando…" else "Consultar resposta",
                    Modifier.height(u.space(50)).then(if(!quizOpen)Modifier.focusRequester(focus)else Modifier),enabled=!fetchingResult){
                    fetchingResult=true
                    scope.launch {
                        try{
                            quizResult=services.localQuizResult(owner,item.str("id"))
                            msg=if(quizResult==null)"A resposta aparece após o encerramento do quiz." else ""
                        }catch(e:CancellationException){throw e}
                        catch(_:Exception){msg="Não foi possível consultar a resposta."}
                        finally{fetchingResult=false}
                    }
                }
            }
            if(voted>=0&&votingAvailable&&!localActivity){
                Spacer(Modifier.height(u.space(12)))
                GlassButton(u,if(editing)"Cancelar alteração" else "Mudar voto",Modifier.height(u.space(50)).focusRequester(changeVoteFocus),enabled=!busy){editing=!editing;msg=""}
                if(editing)Copy("Escolha outra opção",u,18,400,align=TextAlign.Center)
                Spacer(Modifier.height(u.space(12)))
            }
            }
        }else if(msg.startsWith("Opa,")){
            Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){Column(Modifier.padding(horizontal=u.space(25)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(22))){R19WaveIcon(Modifier.size(u.space(110),u.space(54)));Copy(msg,u,24,400,lines=4,align=TextAlign.Center)}}
        }else if(msg.startsWith("Carregando")){Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){NativeSpinner(u,Modifier.size(u.space(48)))}}
        else if(msg.isNotBlank()){Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(18))){R19WaveIcon(Modifier.size(u.space(100),u.space(48)));Copy(msg,u,23,400,lines=4,align=TextAlign.Center)}}}
    }
    if((panel=="chat"||row!=null)&&msg.isNotBlank()&&!msg.startsWith("Opa,")&&!msg.startsWith("Aguardando")&&!(panel!="chat"&&msg.startsWith("Carregando")))Copy(msg,u,19,400,lines=3)
    }
    LaunchedEffect(row?.str("id"),editing,voted>=0,panel,busy){if(panel!="chat"&&!busy){withFrameNanos{};runCatching{(if(row==null)emptyFocus else if(voted>=0&&!editing&&!localActivity)changeVoteFocus else focus).requestFocus()}}}
}

@Composable private fun FlatHeart(liked:Boolean,modifier:Modifier){Canvas(modifier){val w=size.width;val h=size.height;val heart=Path().apply{moveTo(w*.50f,h*.86f);cubicTo(w*.41f,h*.79f,w*.10f,h*.57f,w*.10f,h*.34f);cubicTo(w*.10f,h*.10f,w*.36f,h*.06f,w*.50f,h*.27f);cubicTo(w*.64f,h*.06f,w*.90f,h*.10f,w*.90f,h*.34f);cubicTo(w*.90f,h*.57f,w*.59f,h*.79f,w*.50f,h*.86f);close()};if(liked)drawPath(heart,Color(0xFFF20D0F))else drawPath(heart,Color.White,style=Stroke(w*.065f,join=StrokeJoin.Round))}}

internal data class NativeChatRow(val key:String,val media:JSONObject,val ad:Boolean)
internal fun nativeChatRows(messages:List<JSONObject>,ads:List<JSONObject>):List<NativeChatRow> = buildList{
    messages.forEachIndexed{index,m->val key=m.str("id").ifBlank{"message-$index"};add(NativeChatRow("message:$key",m,false));val ordinal=m.optInt("ordinal",index+1).coerceAtLeast(1);if(ordinal%7==0&&ads.isNotEmpty()){val a=ads[(ordinal/7-1)%ads.size];add(NativeChatRow("ad:$key",a,true))}}
}

@Composable private fun NativePollAnswer(u:TvUnits,label:String,fullAnswer:String,letter:String,accent:Color,modifier:Modifier,enabled:Boolean,selected:Boolean=false,onClick:()->Unit){
    val source=remember{MutableInteractionSource()}
    val hovered by source.collectIsHoveredAsState()
    var focused by remember{mutableStateOf(false)}
    var truncated by remember(label){mutableStateOf(false)}
    val shape=u.round(26)
    Box(modifier.onFocusChanged{focused=it.isFocused}.hoverable(source).clip(shape).background(if(focused)Color(0xFF404044)else Color(0xFF323235)).border(u.space(if(focused||selected)2 else 1),if(focused)Color.White else if(selected)accent else Color(0xFF4A4A4D),shape).clickable(interactionSource=source,indication=null,enabled=enabled,onClick=onClick).padding(horizontal=u.space(13),vertical=u.space(10)),contentAlignment=Alignment.Center){
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(10))){
            Box(Modifier.size(u.space(34)).background(if(focused||selected)accent else Color(0xFFE1E1E2),CircleShape),contentAlignment=Alignment.Center){Copy(letter,u,21,700,color=if(focused||selected)Color.White else Color(0xFF242426))}
            androidx.tv.material3.Text(label,modifier=Modifier.weight(1f),style=u.referenceText(22,500),color=Color.White,maxLines=3,overflow=TextOverflow.Ellipsis,onTextLayout={truncated=it.hasVisualOverflow})
        }
        if(truncated&&(focused||hovered)){
            val gap=with(androidx.compose.ui.platform.LocalDensity.current){u.space(70).roundToPx()}
            Popup(alignment=Alignment.CenterStart,offset=IntOffset(-gap*6,0),properties=PopupProperties(focusable=false,clippingEnabled=false)){
                Box(Modifier.widthIn(max=u.space(430)).background(Color(0xFF303030),u.round(12)).padding(u.space(14))){androidx.tv.material3.Text(fullAnswer,style=u.referenceText(20,400),color=Color.White)}
            }
        }
    }
}

// NEXO_V7_FOUR

// NEXO_V8_GUEST_CHANNELS

// NEXO_LOCAL_V10_20261202

// NEXO_LOCAL_V11_20261202

// NEXO_LOCAL_V12_20261202

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V15_20261202

// NEXO_LOCAL_V20_20261202

// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V31_20261203

// NEXO_POSITIVA_RODADA_15
