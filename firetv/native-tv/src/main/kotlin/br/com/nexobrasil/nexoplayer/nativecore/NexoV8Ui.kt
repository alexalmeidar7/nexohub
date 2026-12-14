package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.ui.draw.drawBehind

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player

internal const val NEXO_V8_LOGIN="Faça login para uma melhor experiência."
internal val LocalNexoV8GuestLogin=compositionLocalOf<(() -> Unit)?>{null}
internal val NexoMessageBackground=Color(0xFF242529)

@Composable internal fun NexoV8Confirm(u:TvUnits,message:String,login:Boolean,onConfirm:()->Unit,onCancel:()->Unit){
    val cancel=remember{FocusRequester()}
    val confirm=remember{FocusRequester()}
    val motion=remember{Animatable(0f)}
    var closing by remember{mutableStateOf(false)}
    var accepted by remember{mutableStateOf(false)}
    val confirmed by rememberUpdatedState(onConfirm)
    val cancelled by rememberUpdatedState(onCancel)
    LaunchedEffect(Unit){withFrameNanos{};runCatching{cancel.requestFocus()};motion.animateTo(1f,tween(280,easing=FastOutSlowInEasing))}
    LaunchedEffect(closing){if(closing){motion.animateTo(0f,tween(180));if(accepted)confirmed()else cancelled()}}
    androidx.activity.compose.BackHandler {if(!closing){accepted=false;closing=true}}
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.42f*motion.value)),contentAlignment=Alignment.Center){
        Column(Modifier.width(u.space(if(login)900 else 780)).graphicsLayer{alpha=motion.value;translationY=(1f-motion.value)*u.space(26).toPx()}.background(NexoMessageBackground,u.round(30)).padding(u.space(40)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(28))){
            Copy(message,u,32,600,lines=3,align=TextAlign.Center)
            CompositionLocalProvider(LocalControlsEnabled provides true){
                Row(horizontalArrangement=Arrangement.spacedBy(u.space(20)),verticalAlignment=Alignment.CenterVertically){
                    GlassButton(u,if(login)"Conectar minha conta Google" else "Sair",Modifier.height(u.space(62)).focusRequester(confirm).r24SpatialFocusProperties{right=cancel},enabled=!closing){accepted=true;closing=true}
                    GlassButton(u,if(login)"Continuar como visitante" else "Vou continuar",Modifier.height(u.space(62)).focusRequester(cancel).r24SpatialFocusProperties{left=confirm},enabled=!closing){accepted=false;closing=true}
                }
            }
        }
    }
}

@Composable internal fun NexoV8OfflineMessage(u:TvUnits,textSize:Int){
    val intro=remember{Animatable(0f)}
    LaunchedEffect(Unit){intro.animateTo(1f,tween(420,easing=FastOutSlowInEasing))}
    val size=(textSize*.78f).toInt().coerceAtLeast(15)
    Column(Modifier.padding(horizontal=u.space(16)).graphicsLayer{alpha=intro.value;scaleX=.93f+.07f*intro.value;scaleY=scaleX}.background(NexoMessageBackground,u.round(if(textSize>=30)24 else 15)).padding(horizontal=u.space(if(textSize>=30)32 else 20),vertical=u.space(if(textSize>=30)24 else 15)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(5))){
        Copy("Opa!",u,size,400,align=TextAlign.Center)
        Copy("Esse canal está offline agora.",u,size,400,lines=2,align=TextAlign.Center)
        Copy("Volte depois.",u,size,400,align=TextAlign.Center)
    }
}

@Composable internal fun NexoV8AnimatedBadge(u:TvUnits,label:String,accent:Color){
    val easing=CubicBezierEasing(.2f,.8f,.2f,1f)
    Box(Modifier.background(accent,u.round(13)).padding(horizontal=u.space(15),vertical=u.space(6)),contentAlignment=Alignment.CenterStart){
        AnimatedContent(targetState=label,transitionSpec={
            ((slideInVertically(tween(450,easing=easing)){it}+fadeIn(tween(320))) togetherWith
             (slideOutVertically(tween(350,easing=easing)){-it}+fadeOut(tween(230)))).using(SizeTransform(clip=true){_,_->tween(450,easing=easing)})
        },label="nexoV8ChannelLabel"){value->Copy(value,u,21,650,color=r28BadgeInk())}
    }
}

@Composable internal fun NexoV8Speaker(u:TvUnits){
    Canvas(Modifier.size(u.space(23))){
        val w=size.width;val h=size.height;val path=Path().apply{moveTo(.08f*w,.35f*h);lineTo(.29f*w,.35f*h);lineTo(.51f*w,.14f*h);lineTo(.51f*w,.86f*h);lineTo(.29f*w,.65f*h);lineTo(.08f*w,.65f*h);close()};drawPath(path,Color.White)
        drawArc(Color.White,-53f,106f,false,Offset(.33f*w,.23f*h),Size(.45f*w,.54f*h),style=Stroke(.075f*w,cap=StrokeCap.Round))
        drawArc(Color.White,-52f,104f,false,Offset(.27f*w,.06f*h),Size(.70f*w,.88f*h),style=Stroke(.075f*w,cap=StrokeCap.Round))
    }
}
@Composable internal fun NexoV8MosaicIcon(u:TvUnits){
    Canvas(Modifier.size(u.space(48))){val gap=size.width*.12f;val side=(size.width-gap)/2;for(y in 0..1)for(x in 0..1)drawRoundRect(nexoStationAccent(),Offset(x*(side+gap),y*(side+gap)),Size(side,side),CornerRadius(side*.18f))}
}

@Composable internal fun NexoV8TrackLoading(u:TvUnits){
    Column(verticalArrangement=Arrangement.spacedBy(u.space(10))){NexoSkeleton(u,Modifier.size(u.space(400),u.space(48)),10);NexoSkeleton(u,Modifier.size(u.space(245),u.space(28)),8)}
}
@Composable internal fun NexoV8VideoLoading(u:TvUnits){
    Box(Modifier.fillMaxSize().background(Color(0xFF101014)),contentAlignment=Alignment.Center){NexoSkeleton(u,u.at(100,150,1720,680),18)}
}
@Composable internal fun NexoV8TileLoading(u:TvUnits,p:Player){
    var buffering by remember(p){mutableStateOf(p.playbackState==Player.STATE_BUFFERING||p.playbackState==Player.STATE_IDLE)}
    DisposableEffect(p){val listener=object:Player.Listener{override fun onPlaybackStateChanged(playbackState:Int){buffering=playbackState==Player.STATE_BUFFERING||playbackState==Player.STATE_IDLE}};p.addListener(listener);onDispose{p.removeListener(listener)}}
    if(buffering)NexoSkeleton(u,Modifier.fillMaxSize(),18)
}
@Composable internal fun NexoV8ChannelLoading(u:TvUnits,audio:Boolean){
    NexoSkeleton(u,u.at(100,76,70,60),12);NexoSkeleton(u,u.at(190,88,210,35),10);NexoSkeleton(u,u.at(420,88,120,35),14)
    NexoSkeleton(u,u.at(1485,76,240,62),30);NexoSkeleton(u,u.at(1751,67,80,80),40)
    if(audio){NexoSkeleton(u,u.at(100,296,440,440),36);Column(u.at(582,376,625,210)){NexoV8TrackLoading(u)};NexoSkeleton(u,u.at(1537,636,283,283),18)}
    NexoSkeleton(u,u.at(172,924,64,64),32);NexoSkeleton(u,u.at(124,936,40,40),20);NexoSkeleton(u,u.at(184,870,40,40),20);NexoSkeleton(u,u.at(184,1000,40,40),20)
    NexoSkeleton(u,u.at(280,936,100,42),12);NexoSkeleton(u,u.at(400,932,380,40),10);NexoSkeleton(u,u.at(1457,940,260,64),32);NexoSkeleton(u,u.at(1737,934,76,76),38)
}

@Composable internal fun NexoV8LoadingDecoration(loading:Boolean):Modifier {
    if(!loading)return Modifier
    val motion=rememberInfiniteTransition(label="v8ImageLoading")
    val opacity by motion.animateFloat(.10f,.22f,infiniteRepeatable(tween(850),RepeatMode.Reverse),label="v8ImageAlpha")
    return Modifier.drawBehind{drawRoundRect(Color.White.copy(alpha=opacity),cornerRadius=CornerRadius(8.dp.toPx()))}
}

// NEXO_V8_GUEST_CHANNELS

// NEXO_V9_STABILITY

// NEXO_LOCAL_V14_20261202

// NEXO_LOCAL_V17_20261202
