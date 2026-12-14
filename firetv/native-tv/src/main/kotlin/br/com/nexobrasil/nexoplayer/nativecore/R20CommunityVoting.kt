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

// Keep polling and callbacks outside the nested Compose layout lambdas.
private class R20VoteState {
    var msg by mutableStateOf("Carregando...")
    var row by mutableStateOf<JSONObject?>(null)
    var voted by mutableIntStateOf(-1)
    var editing by mutableStateOf(false)
    var busy by mutableStateOf(false)
    var counts by mutableStateOf<org.json.JSONArray?>(null)
    var generation=0L
}

@Composable internal fun R20CommunityVoting(u:TvUnits,panel:String,owner:String,services:NativeServices,account:JSONObject?,accent:Color,emptyFocus:FocusRequester){
    val rewards=LocalNexoRewards.current
    val scope=rememberCoroutineScope()
    val writeScope=rewards?.v31Scope?:scope
    val focus=remember{FocusRequester()}
    val changeVoteFocus=remember{FocusRequester()}
    val state=remember(panel,owner,account.str("id")){R20VoteState()}
    val localPoll = panel=="poll" && services.localListenerVotes
    val localBattle = panel=="battle" && services.localListenerVotes
    val localActivity = localPoll || localBattle
    val localOperations=remember(owner,account.str("id")){mutableMapOf<Pair<String,Int>,String>()}
    val localConfirmed=remember(owner,account.str("id"),panel){mutableMapOf<String,Int>()}
    LaunchedEffect(state.row?.str("id")){state.editing=false}
    LaunchedEffect(panel,owner,account.str("id")){
        while(true){
            if(state.busy){delay(500L);continue}
            val generation=state.generation
            try{
                when(panel){
                    "poll"->{
                        val p=services.polls(owner).firstOrNull()
                        val voted=if(p==null||account==null)-1 else if(localPoll)p.optInt("localMyChoice",-1) else (services.rpc("get_player_poll_vote",JSONObject().put("p_poll_id",p.str("id")),true) as? Number)?.toInt()?:-1
                        val counts=if(p==null)null else if(localPoll)p.optJSONArray("localCounts") else (services.rpc("get_player_poll_results",JSONObject().put("p_poll_id",p.str("id"))) as? JSONObject)?.optJSONArray("counts")
                        if(R30PerformanceRules.acceptRefresh(generation,state.generation,state.busy)){
                            val id=p.str("id");if(state.row.str("id")!=id){state.editing=false;state.voted=-1}
                            if(localConfirmed[id]==voted)localConfirmed.remove(id)
                            if(state.row?.toString()!=p?.toString())state.row=p
                            state.voted=localConfirmed[id]?:voted
                            if(state.counts?.toString()!=counts?.toString())state.counts=counts
                            state.msg=if(p==null)"Opa, a gente não tem nenhuma enquete agora, volte depois." else ""
                        }
                    }
                    "battle"->{
                        val result=if(localBattle)services.localListenerPoll(owner,"battle") else services.rpc("nexo_tv_active_battle_v24",JSONObject().put("p_radio_id",owner),account!=null) as? JSONObject
                        val row=result?.takeIf{it.str("id").isNotBlank()}
                        if(R30PerformanceRules.acceptRefresh(generation,state.generation,state.busy)){
                            val id=row.str("id");val choice=row?.optInt("localMyChoice",-1)?:-1
                            if(localBattle&&localConfirmed[id]==choice)localConfirmed.remove(id)
                            if(state.row.str("id")!=id){state.editing=false;state.voted=-1}
                            if(state.row?.toString()!=row?.toString())state.row=row
                            val confirmed=localConfirmed[id]?:choice
                            state.voted=if(localBattle){if(account!=null&&confirmed in 0..1)confirmed+1 else -1}else row?.optInt("my_vote",-1)?:-1
                            state.msg=if(row==null)"Opa, a gente não tem nenhuma batalha musical agora, volte depois." else if(row.optBoolean("voting_available",true)==false)"Votação indisponível: resultado anterior sem votos individuais." else ""
                        }
                    }
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){if(R30PerformanceRules.acceptRefresh(generation,state.generation,state.busy))state.msg="Não foi possível carregar. Tentando novamente."}
            delay(15000L)
        }
    }
    val poll=panel=="poll"
    val item=state.row
    val votingAvailable=item!=null&&(poll||item.optBoolean("voting_available",true))
    val submit:(Int)->Unit={choice->
        if(item!=null&&votingAvailable&&!state.busy&&(state.voted<0||state.editing)){
                        if(account==null){state.msg="Conecte sua conta Google para votar."}
                        else{state.busy=true;state.generation++;writeScope.launch{
                            try{
                                if(localActivity){
                                    val id=item.str("id")
                                    val index=if(localBattle)choice-1 else choice
                                    val operation=localOperations.getOrPut(id to index){UUID.randomUUID().toString()}
                                    services.submitLocalListenerVote(id,index,operation,account.str("id"))
                                    localOperations.remove(id to index)
                                    localConfirmed[id]=index
                                    state.voted=choice;state.editing=false;state.msg="Voto registrado."
                                    try{
                                        val updated=services.localListenerPoll(owner,if(localBattle)"battle" else "poll")
                                        if(updated!=null&&updated.str("id")==id){
                                            if(localBattle)state.row=updated else state.counts=updated.optJSONArray("localCounts")
                                        }
                                    }catch(e:CancellationException){throw e}catch(_:Exception){}
                                    return@launch
                                }
                                val before=rewards?.read()
                                val args=JSONObject().put(if(poll)"p_poll_id" else "p_battle_id",item.str("id")).put(if(poll)"p_answer_index" else "p_choice",choice)
                                val r=services.rpcForUser(if(poll)"submit_player_poll_vote" else "nexo_tv_vote_battle_v24",args,account.str("id")) as? JSONObject
                                if(r==null||!r.optBoolean("ok")){
                                    val reason=r?.optString("reason").orEmpty()
                                    android.util.Log.w("NexoVote","RPC rejected: "+reason)
                                    state.msg=when(reason){"legacy_results_require_migration"->"Votação indisponível: resultado anterior sem votos individuais.";"battle_closed","poll_closed"->"A votação já foi encerrada.";"login_required"->"Conecte sua conta Google para votar.";else->"Não foi possível registrar o voto. Tente novamente."}
                                    return@launch
                                }
                                if(poll)check(r.optInt("answer_index",-1)==choice)
                                state.voted=choice;state.editing=false;state.msg=""
                                if(!poll&&r.has("p1")&&r.has("p2"))state.row=JSONObject(item.toString()).put("my_vote",choice).put("artista1_porcentagem",r.optDouble("p1")).put("artista2_porcentagem",r.optDouble("p2"))
                                try{if(poll)state.counts=(services.rpc("get_player_poll_results",JSONObject().put("p_poll_id",item.str("id"))) as? JSONObject)?.optJSONArray("counts");rewards?.confirm(before,1580f,490f)}catch(e:CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoVote","Voto salvo; atualização de resultados pendente",e)}
                            }catch(e:CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoVote","Falha RPC",e);state.msg=if(localActivity&&e.message=="Pareie novamente a conta para votar.") e.message.orEmpty() else "Não foi possível registrar o voto. Tente novamente."}finally{state.busy=false}
                        }}
        }
    }
    Column(Modifier.fillMaxSize(),horizontalAlignment=Alignment.CenterHorizontally){
        Spacer(Modifier.height(u.space(if(poll)4 else 12)))
        if(item!=null){
            R20VoteContent(u,poll,item,accent,state,focus,changeVoteFocus,Modifier.weight(1f,fill=true),localPoll,localActivity,submit)
        }else if(state.msg.startsWith("Opa,")){
            Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){Column(Modifier.padding(horizontal=u.space(25)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(22))){R19WaveIcon(Modifier.size(u.space(110),u.space(54)));Copy(state.msg,u,24,400,lines=4,align=TextAlign.Center)}}
        }else if(state.msg.startsWith("Carregando")){Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){NativeSpinner(u,Modifier.size(u.space(48)))}}
        else if(state.msg.isNotBlank()){Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(18))){R19WaveIcon(Modifier.size(u.space(100),u.space(48)));Copy(state.msg,u,23,400,lines=4,align=TextAlign.Center)}}}
        if(state.row!=null&&state.msg.isNotBlank()&&!state.msg.startsWith("Opa,")&&!state.msg.startsWith("Aguardando")&&!state.msg.startsWith("Carregando"))Copy(state.msg,u,19,400,lines=3)
    }
    LaunchedEffect(state.row?.str("id"),state.editing,state.voted>=0,panel,state.busy){if(panel!="chat"&&!state.busy){withFrameNanos{};runCatching{(if(state.row==null)emptyFocus else if(state.voted>=0&&!state.editing&&!localActivity)changeVoteFocus else focus).requestFocus()}}}
}

@Composable private fun R20VoteContent(u:TvUnits,poll:Boolean,item:JSONObject,accent:Color,state:R20VoteState,focus:FocusRequester,changeVoteFocus:FocusRequester,modifier:Modifier,localPoll:Boolean,localActivity:Boolean,submit:(Int)->Unit){
            val voteScroll=rememberScrollState()
            LaunchedEffect(item.str("id")){voteScroll.scrollTo(0)}
            Column(modifier.fillMaxWidth().clipToBounds().verticalScroll(voteScroll).padding(horizontal=u.space(6),vertical=u.space(8)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(if(poll)6 else 18))){
            if (localPoll && item.str("localCover").isNotEmpty()) {
                Artwork(safeImage(item.str("localCover")), Modifier.fillMaxWidth().height(u.space(132)), scale=ContentScale.Fit)
            }
            if(poll){val question=item.str("pergunta");val font=when{question.length>180->20;question.length>110->24;else->27};androidx.tv.material3.Text(question,style=u.referenceText(font,600).copy(lineHeight=u.text(font*1.15f)),color=Color.White,modifier=Modifier.fillMaxWidth(),maxLines=Int.MAX_VALUE)} else Copy("Quem merece ganhar essa batalha?",u,20,500,lines=2,align=TextAlign.Center)
            Spacer(Modifier.height(u.space(if(poll)18 else 10)))
            val answers=if(poll)(1..item.optInt("localChoiceCount",4)).map{item.str("resposta"+it)} else (1..2).map{item.str("artista"+it+"_musica")+" — "+item.str("artista"+it+"_nome")}
            val votingAvailable=poll||item.optBoolean("voting_available",true)
            // Changing a vote updates the existing row atomically; never delete it first.
            val firstAnswer=answers.indexOfFirst{it.isNotBlank()}
            Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(10))){
                if(poll)answers.forEachIndexed{i,answer->
                    if(answer.isNotBlank()){
                        val result=state.counts?.optInt(i)?.let{" · "+it+" votos"}.orEmpty()
                        NativePollAnswer(u,answer+result,answer,('A'+i).toString(),accent,Modifier.fillMaxWidth().heightIn(min=u.space(66)).then(if(i==state.voted||i==firstAnswer&&state.voted<0)Modifier.focusRequester(focus)else Modifier),enabled=!state.busy,selected=state.voted==i){if(state.voted<0||state.editing)submit(i)}
                    }
                }else Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(u.space(18))){
                    (1..2).forEach{choice->
                        R20BattleChoice(u,item,choice,accent,state,focus,submit)
                    }
                }
            }
            if(state.voted>=0&&votingAvailable&&!localActivity){
                Spacer(Modifier.height(u.space(12)))
                GlassButton(u,if(state.editing)"Cancelar alteração" else "Mudar voto",Modifier.height(u.space(50)).focusRequester(changeVoteFocus),enabled=!state.busy){state.editing=!state.editing;state.msg=""}
                if(state.editing)Copy("Escolha outra opção",u,18,400,align=TextAlign.Center)
                Spacer(Modifier.height(u.space(12)))
            }
            }
}

@Composable private fun R20BattleChoice(u:TvUnits,item:JSONObject,choice:Int,accent:Color,state:R20VoteState,focus:FocusRequester,submit:(Int)->Unit){
                        var focused by remember{mutableStateOf(false)}
                        val enabled=!state.busy;val shape=u.round(24)
                        Box(Modifier.fillMaxWidth().height(u.space(155)).then(if((choice==state.voted||state.voted<0&&choice==1)&&enabled)Modifier.focusRequester(focus)else Modifier).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=enabled}.r27FocusRing(u,focused,24).border(u.space(if(state.voted==choice)3 else 0),if(state.voted==choice)accent else Color.Transparent,shape).clip(shape).background(Color(0xFF242529)).clickable(interactionSource=remember{MutableInteractionSource()},indication=null,enabled=enabled){if(state.voted<0||state.editing)submit(choice)}){
                            Row(Modifier.fillMaxSize().padding(u.space(10)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(14))){
                                Artwork(safeImage(item.str("artista"+choice+"_imagem")),Modifier.size(u.space(132)).clip(u.round(15)),scale=ContentScale.Crop)
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(6))){
                                    Copy(item.str("artista"+choice+"_musica"),u,22,700,lines=2)
                                    Copy(item.str("artista"+choice+"_nome"),u,19,500,lines=2)
                                    val percent=item.optDouble("artista"+choice+"_porcentagem",Double.NaN)
                                    if(percent.isFinite()){val pct=percent.coerceIn(0.0,100.0);Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(8))){Box(Modifier.weight(1f).height(u.space(6)).clip(CircleShape).background(Color.White.copy(alpha=.16f))){Box(Modifier.fillMaxWidth((pct/100).toFloat()).fillMaxHeight().background(accent))};Copy(pct.toInt().toString()+"%",u,18,600)}}
                                    if(state.voted==choice)Copy("✓ Seu voto",u,15,500,color=accent)
                                }
                            }
                        }
}


@Composable private fun NativePollAnswer(u:TvUnits,label:String,fullAnswer:String,letter:String,accent:Color,modifier:Modifier,enabled:Boolean,selected:Boolean=false,onClick:()->Unit){
    val source=remember{MutableInteractionSource()}
    val hovered by source.collectIsHoveredAsState()
    var focused by remember{mutableStateOf(false)}
    var truncated by remember(label){mutableStateOf(false)}
    val shape=u.round(26)
    Box(modifier.onFocusChanged{focused=it.isFocused}.hoverable(source).r27FocusRing(u,focused,26).clip(shape).background(if(focused)Color(0xFF404044)else Color(0xFF323235)).border(u.space(if(selected)2 else 1),if(selected)accent else Color(0xFF4A4A4D),shape).clickable(interactionSource=source,indication=null,enabled=enabled,onClick=onClick).padding(horizontal=u.space(13),vertical=u.space(10)),contentAlignment=Alignment.Center){
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(10))){
            Box(Modifier.size(u.space(34)).background(if(focused||selected)accent else Color(0xFFE1E1E2),CircleShape),contentAlignment=Alignment.Center){Copy(letter,u,21,700,color=if(focused||selected)r28BadgeInk() else Color(0xFF242426))}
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


