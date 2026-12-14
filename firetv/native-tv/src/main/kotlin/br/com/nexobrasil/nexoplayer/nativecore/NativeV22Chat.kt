@file:OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)

package br.com.nexobrasil.nexoplayer.nativecore

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.ui.input.key.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable internal fun NativeV22ChatPanel(u:TvUnits,owner:String?,services:NativeServices,ads:List<JSONObject>,active:Boolean,pinned:Boolean,onPin:()->Unit,onClose:()->Unit,user:String="",onReleaseFocus:()->Unit={},entryFocus:FocusRequester=FocusRequester.Default,bottomExit:FocusRequester=FocusRequester.Default,topExit:FocusRequester=FocusRequester.Default,surfaceKey:String="",inputSerial:Int=0,onChatFocus:(Boolean)->Unit={},keepAlive:Boolean=active,ownAvatar:Any?=null,onShowControls:()->Unit=onReleaseFocus){
    var messages by remember(owner,user){mutableStateOf<List<JSONObject>>(services.v27CachedRows("chat16:$owner:$user")?.sortedBy{it.str("created_at")}?.takeLast(20)?:emptyList())}
    var ownId by remember(owner,user){mutableStateOf("")}
    val pendingLikes=remember(owner,user){mutableStateMapOf<String,Boolean>()}
    var status by remember(owner,user){mutableStateOf("Aguardando mensagens ...")}
    var hasFocus by remember{mutableStateOf(false)}
    var selected by remember{mutableStateOf("")}
    var help by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var notice by remember{mutableStateOf("")}
    var shakeId by remember{mutableStateOf("")}
    var shakeSerial by remember{mutableIntStateOf(0)}
    val list=rememberLazyListState()
    val closeFocus=remember{FocusRequester()}
    val waveFocus=remember{FocusRequester()}
    var lastSelected by remember(owner,user){mutableStateOf("")}
    var closeFocused by remember{mutableStateOf(false)}
    val lastFocus=remember{FocusRequester()}
    val emptyFocus=remember{FocusRequester()}
    val messageFocuses=remember{mutableMapOf<String,FocusRequester>()}
    var entrySerial by remember{mutableIntStateOf(0)}
    val scope=rememberCoroutineScope()
    val latestPinned by rememberUpdatedState(pinned)
    val latestRelease by rememberUpdatedState(onReleaseFocus)
    val latestChatFocus by rememberUpdatedState(onChatFocus)
    DisposableEffect(Unit){onDispose{latestChatFocus(false)}}
    val seen=remember(owner,user){mutableSetOf<String>()}
    var initialized by remember(owner,user){mutableStateOf(false)}
    val rows=remember(messages,ads){nativeChatRows(messages.sortedWith(compareBy<JSONObject>{runCatching{java.time.OffsetDateTime.parse(it.str("created_at")).toInstant().toEpochMilli()}.getOrDefault(0L)}.thenBy{it.optInt("ordinal",0)}),ads)}
    val lastMessageIndex=rows.indexOfLast{!it.ad}
    val firstMessageIndex=rows.indexOfFirst{!it.ad}
    fun restoreMessage(id:String){selected="";scope.launch{withFrameNanos{};runCatching{messageFocuses[id]?.requestFocus()}}}
    LaunchedEffect(entrySerial){if(entrySerial>0&&active){
        selected="";help=false
        if(lastMessageIndex>=0){list.scrollToItem(lastMessageIndex);withFrameNanos{};withFrameNanos{};val accepted:Any?=runCatching{lastFocus.requestFocus()}.getOrNull();if(accepted==null||accepted==false)runCatching{closeFocus.requestFocus()}}
        else {withFrameNanos{};runCatching{emptyFocus.requestFocus()}}
    }}
    fun tone(){runCatching{val t=android.media.ToneGenerator(android.media.AudioManager.STREAM_MUSIC,40);t.startTone(android.media.ToneGenerator.TONE_PROP_ACK,140);scope.launch{try{delay(250)}finally{t.release()}}}}
    LaunchedEffect(owner,user,keepAlive){
        if(!keepAlive||owner.isNullOrBlank())return@LaunchedEffect
        if(user.isNotBlank())try{ownId=services.friendProfileId(owner,user)}catch(e:CancellationException){throw e}catch(_:Exception){}
        while(true){
            try{
                val fresh=services.v25Chat(owner)
                if(initialized){
                    fresh.forEach{m->
                        val id=m.str("id");val wave=m.str("wave_token")
                        if(m.optBoolean("reply_to_me")&&seen.add("reply:$id"))tone()
                        if(wave.isNotBlank()&&seen.add("wave:$wave")){shakeId=id;shakeSerial++;tone()}
                    }
                }else{fresh.forEach{m->seen.add("reply:"+m.str("id"));if(m.str("wave_token").isNotBlank())seen.add("wave:"+m.str("wave_token"))};initialized=true}
                // Do not recompose the list for identical server snapshots.
                if(fresh.map{it.toString()}!=messages.map{it.toString()})messages=fresh
                status=if(fresh.isEmpty())"Aguardando mensagens ..." else ""
            }catch(e:CancellationException){throw e}catch(_:Exception){
                try{val fresh=services.chat(owner);if(fresh.map{it.toString()}!=messages.map{it.toString()})messages=fresh;status=if(fresh.isEmpty())"Aguardando mensagens ..." else ""}catch(e:CancellationException){throw e}catch(_:Exception){status="Não foi possível atualizar o chat."}
            }
            delay(5000L)
        }
    }
    LaunchedEffect(active){if(active){withFrameNanos{};runCatching{closeFocus.requestFocus()}}}
    LaunchedEffect(active,hasFocus,inputSerial){if(active&&hasFocus){delay(10000L);latestRelease()}}
    // Cancel the live-return coroutine when a message receives focus again.
    LaunchedEffect(active,rows.lastOrNull()?.key,hasFocus){if(active&&rows.isNotEmpty()&&!hasFocus){list.animateScrollToItem(rows.lastIndex)}}
    LaunchedEffect(help){if(help){delay(5000);help=false}}
    LaunchedEffect(notice){if(notice.isNotBlank()){delay(3500);notice=""}}
    BackHandler(enabled=active){onClose()}
    LaunchedEffect(active){if(!active){selected="";hasFocus=false;latestChatFocus(false)}}

    AnimatedVisibility(visible=active,modifier=u.at(1385,145,435,745),enter=slideInHorizontally(tween(280)){it/3}+fadeIn(tween(280)),exit=slideOutHorizontally(tween(220)){it/3}+fadeOut(tween(220))){
    Column(Modifier.fillMaxSize().onFocusChanged{hasFocus=it.hasFocus;latestChatFocus(it.hasFocus&&active)}.onPreviewKeyEvent{e->
        if(e.type==KeyEventType.KeyDown&&e.key==Key.DirectionLeft&&hasFocus){runCatching{closeFocus.requestFocus()};true}else false
    }.focusGroup(),verticalArrangement=Arrangement.spacedBy(u.space(8))){
        Row(Modifier.fillMaxWidth().height(u.space(52)),horizontalArrangement=Arrangement.spacedBy(u.space(9),Alignment.End),verticalAlignment=Alignment.CenterVertically){
            GlassButton(u,"",Modifier.size(u.space(42)).focusRequester(closeFocus).onFocusChanged{closeFocused=it.isFocused}.focusProperties{down=entryFocus;up=FocusRequester.Cancel;right=FocusRequester.Cancel},icon="left",enabled=active,onClick=onClose)
        }
        if(help)Copy("Participe e responda pelo celular.",u,19,500,lines=3)
        if(notice.isNotBlank())Copy(notice,u,18,500,lines=3)
        if(rows.isEmpty())Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.BottomCenter){Box(Modifier.fillMaxWidth().focusRequester(emptyFocus).focusProperties{up=closeFocus;down=bottomExit;left=bottomExit}.focusable(enabled=active).background(Color(0xFF242326).copy(alpha=.97f),u.round(25)).padding(u.space(20))){Copy(status.ifBlank{"Aguardando mensagens ..."},u,22,500,lines=3)}}
        else LazyColumn(Modifier.weight(1f).fillMaxWidth().graphicsLayer{compositingStrategy=CompositingStrategy.Offscreen}.drawWithContent{drawContent();val fade=u.space(54).toPx().coerceAtMost(size.height);if(fade>0f&&list.canScrollBackward)drawRect(Brush.verticalGradient(listOf(Color.Transparent,Color.Black),startY=0f,endY=fade),size=androidx.compose.ui.geometry.Size(size.width,fade),blendMode=BlendMode.DstIn)},state=list,verticalArrangement=Arrangement.spacedBy(u.space(9),Alignment.Bottom),contentPadding=PaddingValues(u.space(6))){
            items(rows.size,key={rows[it].key}){index->
                val entry=rows[index]
                // New cards enter from the bottom.
                val motion=remember(entry.key){Animatable(if(initialized)0f else 1f)}
                LaunchedEffect(entry.key){motion.animateTo(1f,tween(320,easing=FastOutSlowInEasing))}
                val enter=Modifier.graphicsLayer{translationY=(1f-motion.value)*u.space(38).toPx();alpha=motion.value}
                if(entry.ad){val reportStaticAd=LocalNativeAdMetric.current;coil.compose.AsyncImage(safeImage(entry.media.str("url")),null,Modifier.fillMaxWidth().height(u.space(125)).then(enter).clip(u.round(22)),contentScale=ContentScale.Fit,onSuccess={val campaign=entry.media.str("localCampaignId");if(campaign.isNotBlank())reportStaticAd("chat_ads",campaign,"impression")})}else{
                    val m=entry.media;val id=m.str("id")
                    val messageFocus=remember(id){FocusRequester()}
                    DisposableEffect(id,messageFocus){messageFocuses[id]=messageFocus;onDispose{if(messageFocuses[id]===messageFocus)messageFocuses.remove(id)}}
                    var focused by remember{mutableStateOf(false)}
                    val liked=pendingLikes[id]?:m.optBoolean("liked")
                    val count=(m.optInt("likes")+(if(liked==m.optBoolean("liked"))0 else if(liked)1 else -1)).coerceAtLeast(0)
                    val wobble=remember{Animatable(0f)}
                    LaunchedEffect(shakeSerial){if(shakeSerial>0&&shakeId==id){repeat(3){wobble.animateTo(6f,tween(55));wobble.animateTo(-6f,tween(55))};wobble.animateTo(0f,tween(90))}}
                    Column(Modifier.fillMaxWidth().then(enter).graphicsLayer{translationX=u.space(wobble.value.toInt()).toPx()}.onFocusChanged{focused=it.hasFocus;if(it.hasFocus)lastSelected=id}.focusGroup().padding(u.space(5)).r27FocusRing(u,focused,22).clip(u.round(22)).background(Color(0xFF242326).copy(alpha=.97f)).padding(u.space(13)),verticalArrangement=Arrangement.spacedBy(u.space(10))){
                        Row(Modifier.fillMaxWidth().focusRequester(messageFocus).then(if(index==lastMessageIndex)Modifier.focusRequester(lastFocus)else Modifier).focusProperties{
                            if(index==firstMessageIndex)up=closeFocus
                            if(index==lastMessageIndex)down=FocusRequester.Cancel
                            left=FocusRequester.Cancel;right=closeFocus
                        }.clickable(enabled=active,indication=null,interactionSource=remember{androidx.compose.foundation.interaction.MutableInteractionSource()}){if(owner!=null&&user.isNotBlank()&&id.isNotBlank()&&!pendingLikes.containsKey(id)){
                            pendingLikes[id]=!liked;scope.launch{try{services.v25ChatAction(owner,id,if(liked)"unlike" else "like",user);val fresh=services.v25Chat(owner);messages=fresh}catch(e:CancellationException){throw e}catch(_:Exception){notice="Não foi possível curtir."}finally{pendingLikes.remove(id)}}
                        }},verticalAlignment=Alignment.Top,horizontalArrangement=Arrangement.spacedBy(u.space(13))){
                            NativeAvatarImage(if(ownAvatar!=null&&ownId.isNotBlank()&&m.str("v31_author_id")==ownId)ownAvatar else nativeProfileAvatar(m.str("avatar_url")),Modifier.size(u.space(67)).clip(CircleShape))
                            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(7))){
                                val author=m.str("nome").ifBlank{"Ouvinte"}
                                if(m.str("reply_name").isNotBlank()){
                                    Box(Modifier.background(Color.White.copy(alpha=.10f),u.round(10)).padding(horizontal=u.space(10),vertical=u.space(5))){Copy(author,u,23,600,lines=2)}
                                    Copy(if(m.optBoolean("reply_to_me"))"Respondeu a você" else "Respondeu a "+m.str("reply_name"),u,17,600,color=Color(0xFFFFA3A3),lines=3)
                                    Box(Modifier.fillMaxWidth().background(Color(0xFF39393C),u.round(12)).padding(u.space(10))){Copy(m.str("reply_text"),u,18,400,color=Color.White.copy(alpha=.83f),lines=Int.MAX_VALUE)}
                                    Box(Modifier.fillMaxWidth().background(Color.White.copy(alpha=.045f),u.round(12)).padding(u.space(9))){Copy(m.str("message"),u,20,400,lines=Int.MAX_VALUE)}
                                }else{Copy(author,u,25,600,lines=2);Copy(m.str("message"),u,20,400,lines=Int.MAX_VALUE)}
                                if(count>0||focused)Copy((if(liked)"♥ " else "♡ ")+count+(if(focused)"   ·   OK para "+(if(liked)"descurtir" else "curtir") else ""),u,18,600,color=if(liked)Color(0xFFFF6666)else Color.White)
                            }
                        }

                    }
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(u.space(2)).focusRequester(entryFocus).onFocusChanged{if(it.isFocused&&active)entrySerial++}.focusProperties{up=closeFocus;down=bottomExit;left=bottomExit}.focusable(enabled=active))
    }
    }
}

// NEXO_LOCAL_V27_20261203
// NEXO_LOCAL_V31_20261203
