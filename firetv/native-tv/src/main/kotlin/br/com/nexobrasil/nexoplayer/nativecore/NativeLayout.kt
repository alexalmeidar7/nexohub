@file:OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)

package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.nativeCanvas

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.SizeTransform
import androidx.compose.foundation.focusable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.drawscope.rotate
import kotlin.math.*
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.*
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithCache
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.zIndex
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.graphics.SolidColor
import androidx.activity.compose.BackHandler
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

internal fun TvUnits.at(x:Number,y:Number,w:Number,h:Number) = Modifier.offset(space(x),space(y)).size(space(w),space(h))
internal val LocalControlsEnabled = compositionLocalOf { true }
internal val glass = Brush.linearGradient(listOf(Color(0x705C5C60),Color(0x80232327),Color(0xA018181B)))
internal val interactionGlass = Brush.linearGradient(listOf(Color(0xED303034),Color(0xF2212125),Color(0xF518181B)))
private fun accentGlass(c:Color)=Brush.linearGradient(listOf(androidx.compose.ui.graphics.lerp(c,Color.White,.24f),c,Color(0xFF292124)))
internal fun TvUnits.round(radius:Number)=RoundedCornerShape(space(radius))

@Composable internal fun Copy(text:String,u:TvUnits,size:Int,weight:Int=400,modifier:Modifier=Modifier,lines:Int=1,color:Color=Color.White,align:TextAlign=TextAlign.Start) {
    Text(text,modifier=modifier,color=color,style=u.referenceText(size,weight).copy(lineHeight=u.text(size*1.16f)),maxLines=lines,overflow=TextOverflow.Ellipsis,textAlign=align)
}
// Keep the previous successful image until its replacement has been decoded.
@Composable private fun readyVisualUrl(url:String?,width:Int,height:Int):String {
    val context=androidx.compose.ui.platform.LocalContext.current
    var ready by remember { mutableStateOf("") }
    LaunchedEffect(url,width,height){
        if(url.isNullOrBlank()){ready="";return@LaunchedEffect}
        val valid=safeImage(url)?:return@LaunchedEffect
        try{
            val request=coil.request.ImageRequest.Builder(context).data(valid).size(width,height).build()
            if(coil.Coil.imageLoader(context).execute(request) is coil.request.SuccessResult)ready=valid
        }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){}
    }
    return ready
}
@Composable private fun PlainVisual(url:String,modifier:Modifier,width:Int,height:Int,bottom:Boolean=false){
    val context=androidx.compose.ui.platform.LocalContext.current
    if(url.isNotBlank()){
        val model=remember(context,url,width,height){coil.request.ImageRequest.Builder(context).data(url).size(width,height).build()}
        AsyncImage(model,null,modifier,contentScale=ContentScale.Fit,alignment=if(bottom)Alignment.BottomCenter else Alignment.Center)
    }
}
@Composable internal fun Artwork(model:Any?,modifier:Modifier,desc:String?=null,scale:ContentScale=ContentScale.Fit,filter:ColorFilter?=null) {
    if(model!=null&&model!=""){
        var imageLoading by remember(model){mutableStateOf(true)}
        AsyncImage(model,desc,modifier.then(NexoV8LoadingDecoration(imageLoading)),contentScale=scale,colorFilter=filter,onLoading={imageLoading=true},onSuccess={imageLoading=false},onError={imageLoading=false})
    }
}
@Composable internal fun GlassButton(u:TvUnits,label:String,modifier:Modifier=Modifier,icon:String?=null,accent:Color?=null,enabled:Boolean=true,outline:Boolean=false,accentRing:Boolean=false,loading:Boolean=false,iconAfter:Boolean=false,onClick:()->Unit) {
    var focused by remember { mutableStateOf(false) }
    val shape=CircleShape
    val active=enabled && LocalControlsEnabled.current
    
    Row(modifier.r27FocusRing(u,focused&&active,circle=true).clip(shape).onFocusChanged { focused=it.isFocused }.focusProperties { canFocus=active }
        .background(if(outline) Brush.linearGradient(listOf(Color.Transparent,Color.Transparent)) else if(icon=="spark") Brush.linearGradient(listOf(if(focused)Color(0xFF505053) else Color(0xFF303033),Color(0xFF202023))) else if(accent!=null && !accentRing) accentGlass(accent) else glass,shape)
        .then(if(icon=="spark")Modifier else Modifier.border(u.space(if(accentRing) 3 else if(outline) 2 else 1),if(outline) Color.White else if(accentRing) accent ?: Color.White else Color.White.copy(alpha=.16f),shape))
        .clickable(interactionSource=remember{androidx.compose.foundation.interaction.MutableInteractionSource()},indication=null,enabled=active,onClick=onClick).semantics { contentDescription=label.ifEmpty{when(icon){"play"->"Reproduzir";"pause"->"Pausar";"left"->"Voltar";"up"->"Navegar para cima";"down"->"Navegar para baixo";"search"->"Buscar";"spark"->"Interatividade";else->"Controle"}} }
        .padding(horizontal=u.space(if(icon!=null && label.isEmpty()) 0 else 20)),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.Center) {
        if(loading) NativeSpinner(u,Modifier.size(u.space(29))) else if(icon=="spark") R22InteractionIcon(Modifier.size(u.space(37)),nexoStationAccent(accent ?: nexoStationAccent()),active) else if(icon!=null&&!iconAfter) Symbol(icon,Modifier.size(u.space(if(icon=="help")18 else 29)))
        if(label.isNotEmpty()) {
            if(icon!=null&&!iconAfter) Spacer(Modifier.width(u.space(10)))
            Copy(label,u,22,500)
        }
        if(!loading&&icon!=null&&iconAfter){if(label.isNotEmpty())Spacer(Modifier.width(u.space(10)));Symbol(icon,Modifier.size(u.space(29)))}
    }
}

@Composable internal fun Symbol(kind:String,modifier:Modifier,tint:Color=Color.White) {
    Canvas(modifier) {
        val w=size.width;val h=size.height;val sw=w*.075f
        fun p(x:Float,y:Float)=Offset(w*x,h*y)
        fun line(a:Offset,b:Offset)=drawLine(tint,a,b,sw,StrokeCap.Round)
        fun path(vararg pts:Pair<Float,Float>) { val path=Path();pts.forEachIndexed { i,v->if(i==0)path.moveTo(w*v.first,h*v.second) else path.lineTo(w*v.first,h*v.second) };drawPath(path,tint,style=Stroke(sw,cap=StrokeCap.Round)) }
        when(kind) {
            "play" -> { val s=Path().apply{moveTo(w*.34f,h*.20f);lineTo(w*.80f,h*.50f);lineTo(w*.34f,h*.80f);close()};drawPath(s,tint) }
            "pause" -> { line(p(.37f,.24f),p(.37f,.76f));line(p(.63f,.24f),p(.63f,.76f)) }
            "left" -> {
                val back=Path().apply{moveTo(w*.32f,h*.77f);lineTo(w*.62f,h*.77f);cubicTo(w*.98f,h*.77f,w*.98f,h*.25f,w*.62f,h*.25f);lineTo(w*.18f,h*.25f);moveTo(w*.40f,h*.06f);lineTo(w*.18f,h*.25f);lineTo(w*.40f,h*.44f)}
                drawPath(back,tint,style=Stroke(w*.055f,cap=StrokeCap.Round,join=androidx.compose.ui.graphics.StrokeJoin.Round))
            }
            "right" -> path(.32f to .20f,.62f to .50f,.32f to .80f)
            "up" -> path(.20f to .62f,.50f to .32f,.80f to .62f)
            "down" -> path(.20f to .38f,.50f to .68f,.80f to .38f)
            "help" -> {drawArc(tint,195f,255f,false,p(.28f,.10f),Size(w*.44f,h*.43f),style=Stroke(sw,cap=StrokeCap.Round));line(p(.50f,.53f),p(.50f,.65f));drawCircle(tint,w*.045f,p(.50f,.84f))}
            "search" -> { drawCircle(tint,w*.27f,p(.40f,.40f),style=Stroke(sw));line(p(.60f,.60f),p(.84f,.84f)) }
            "audio" -> { drawArc(tint,180f,180f,false,p(.12f,.12f),Size(w*.76f,h*.76f),style=Stroke(sw));line(p(.12f,.50f),p(.12f,.80f));line(p(.88f,.50f),p(.88f,.80f));line(p(.12f,.80f),p(.30f,.80f));line(p(.70f,.80f),p(.88f,.80f)) }
            "video" -> { drawRoundRect(tint,p(.10f,.20f),Size(w*.80f,h*.56f),androidx.compose.ui.geometry.CornerRadius(w*.08f),style=Stroke(sw));line(p(.32f,.90f),p(.68f,.90f)) }
            "catalog" -> { drawRect(tint,p(.12f,.37f),Size(w*.76f,h*.50f),style=Stroke(sw));path(.12f to .37f,.08f to .22f,.81f to .06f,.86f to .22f,.12f to .37f) }
            "calendar" -> { drawRoundRect(tint,p(.12f,.20f),Size(w*.76f,h*.67f),androidx.compose.ui.geometry.CornerRadius(w*.08f),style=Stroke(sw));line(p(.12f,.43f),p(.88f,.43f));line(p(.32f,.10f),p(.32f,.30f));line(p(.68f,.10f),p(.68f,.30f)) }
            "minus" -> line(p(.2f,.5f),p(.8f,.5f))
            "plus" -> { line(p(.5f,.16f),p(.5f,.84f));line(p(.16f,.5f),p(.84f,.5f)) }
            "spark" -> { path(.5f to .10f,.60f to .39f,.88f to .50f,.60f to .61f,.50f to .90f,.40f to .61f,.12f to .50f,.40f to .39f,.50f to .10f) }
            "sun" -> {drawCircle(tint,w*.23f,p(.50f,.50f),style=Stroke(sw));repeat(8){i->val a=i*Math.PI/4;val x=kotlin.math.cos(a).toFloat();val y=kotlin.math.sin(a).toFloat();line(p(.5f+x*.34f,.5f+y*.34f),p(.5f+x*.46f,.5f+y*.46f))}}
            "cloud" -> {drawRoundRect(tint,p(.10f,.45f),Size(w*.80f,h*.34f),androidx.compose.ui.geometry.CornerRadius(w*.16f),style=Stroke(sw));drawArc(tint,190f,160f,false,p(.23f,.18f),Size(w*.47f,h*.48f),style=Stroke(sw))}
            "mic" -> {drawRoundRect(tint,p(.36f,.07f),Size(w*.28f,h*.54f),androidx.compose.ui.geometry.CornerRadius(w*.14f),style=Stroke(sw));drawArc(tint,0f,180f,false,p(.20f,.25f),Size(w*.60f,h*.52f),style=Stroke(sw));line(p(.50f,.77f),p(.50f,.92f));line(p(.33f,.92f),p(.67f,.92f))}
            "rain" -> {drawRoundRect(tint,p(.10f,.28f),Size(w*.80f,h*.35f),androidx.compose.ui.geometry.CornerRadius(w*.16f),style=Stroke(sw));repeat(3){i->val x=.28f+i*.22f;line(p(x,.72f),p(x-.06f,.90f))}}
            "chat" -> {drawRoundRect(tint,p(.12f,.12f),Size(w*.76f,h*.58f),androidx.compose.ui.geometry.CornerRadius(w*.13f),style=Stroke(sw));path(.30f to .70f,.30f to .88f,.52f to .70f)}
            "history" -> {
                line(p(.12f,.20f),p(.66f,.20f));line(p(.12f,.40f),p(.58f,.40f));line(p(.12f,.60f),p(.41f,.60f))
                line(p(.72f,.35f),p(.72f,.76f));line(p(.72f,.35f),p(.91f,.43f))
                drawOval(tint,p(.48f,.68f),Size(w*.26f,h*.20f),style=Stroke(sw))
            }
            "poll" -> {repeat(3){i->val y=.23f+i*.25f;path(.10f to y,.19f to (y+.08f),.32f to (y-.07f));line(p(.45f,y),p(.9f,y))}}
            "battle" -> {line(p(.16f,.16f),p(.83f,.83f));line(p(.83f,.16f),p(.16f,.83f));line(p(.11f,.70f),p(.30f,.89f));line(p(.70f,.89f),p(.89f,.70f))}
            "music" -> { line(p(.53f,.12f),p(.53f,.70f));line(p(.53f,.12f),p(.82f,.28f));drawOval(tint,p(.20f,.65f),Size(w*.33f,h*.22f),style=Stroke(sw)) }
            "user" -> { drawCircle(tint,w*.18f,p(.50f,.30f),style=Stroke(sw));drawArc(tint,180f,180f,false,p(.15f,.54f),Size(w*.70f,h*.60f),style=Stroke(sw)) }
        }
    }
}

@Composable private fun RailItem(u:TvUnits,icon:String,label:String,accent:Color,modifier:Modifier=Modifier,avatar:Any=R.drawable.visitor_avatar,loading:Boolean=false,expanded:Boolean=false,onClick:()->Unit) {
    var focused by remember { mutableStateOf(false) }
    val shape=CircleShape
    val active=LocalControlsEnabled.current
    Row(modifier.onFocusChanged { focused=it.isFocused }.focusProperties { canFocus=active }
        .height(u.space(76)).r27FocusRing(u,focused&&active,circle=true).clip(shape)
        .background(if(focused&&active) accentGlass(accent) else Brush.linearGradient(listOf(Color.Transparent,Color.Transparent)),shape)
        .clickable(enabled=active,onClick=onClick).semantics { contentDescription=label }
        .padding(u.space(7)),verticalAlignment=Alignment.CenterVertically) {
        Box(Modifier.size(u.space(62)).background(accentGlass(accent),shape).clip(shape),contentAlignment=Alignment.Center) {
            if(loading)NexoScheduleSpinner(u,Modifier.size(u.space(32))) else if(icon=="user") NativeAvatarImage(avatar,Modifier.fillMaxSize())
            else Symbol(icon,Modifier.size(u.space(30)),if(BuildConfig.STATION_SLUG=="interativafm")Color(0xFF242428)else Color.White)
        }
        AnimatedVisibility(visible=(focused||expanded)&&active,
            enter=expandHorizontally(tween(260,easing=CubicBezierEasing(.2f,.82f,.2f,1f)),expandFrom=Alignment.Start)+fadeIn(tween(220,delayMillis=60)),
            exit=shrinkHorizontally(tween(260,easing=CubicBezierEasing(.2f,.82f,.2f,1f)),shrinkTowards=Alignment.Start)+fadeOut(tween(220))) {
            Row(verticalAlignment=Alignment.CenterVertically){Spacer(Modifier.width(u.space(12)));Copy(label,u,24,600,color=if(BuildConfig.STATION_SLUG=="interativafm")Color(0xFF242428)else Color.White);Spacer(Modifier.width(u.space(22)))}
        }
    }
}

@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable internal fun NativeLayout(
    screen:Screen,inputSerial:Int,station:StationBootstrap?,stationName:String,payload:JSONObject?,track:JSONObject?,incomingDisplayTrack:JSONObject?,program:JSONObject?,presenter:JSONObject?,artistArtwork:String,smartBackgrounds:Map<String,NexoBackgroundSpec>,backgroundAd:String,bannerLink:String,bannerQr:Boolean,onBannerQr:(Boolean)->Unit,onBannerImpression:()->Unit={},visualAd:JSONObject?=null,splashSponsor:JSONObject?=null,
    player:ExoPlayer,playing:Boolean,buffering:Boolean,failure:String?,playerError:String?,controls:Boolean,chrome:Float,interaction:Boolean,videoPrompt:Boolean,r21VideoTrackWindow:Boolean,youtubeRequested:Boolean,onYoutubePlaying:(Boolean)->Unit,onYoutubeError:(String?)->Unit,
    banner:String,historyAd:JSONObject?,panelAd:JSONObject?,chatAds:List<JSONObject>,backgroundAdEndsAt:Long,sponsor:String?,weather:JSONObject?,history:List<JSONObject>,historyLoading:Boolean,historyError:Boolean,notice:String?,video:List<StationChannel>,selected:StationChannel?,
    onRetry:()->Unit,onToggle:()->Unit,onBack:()->Unit,onOpen:(Screen)->Unit,onChannel:(Int)->Unit,onVideo:(StationChannel)->Unit,onMosaic:()->Unit,
    onInteraction:()->Unit,onMyArea:()->Unit={},directMyArea:Boolean=false,directAreaProfileId:String="",onNotice:(String?)->Unit,leavingScreen:Boolean,onVideoTrayFocus:(Boolean)->Unit,onSmartChatFocus:(Boolean)->Unit={},onChatShowControls:()->Unit={},chatKeepAlive:Boolean=false,
    profileLoading:Boolean=false,entryPending:Boolean,guestName:String,guestAvatar:Int,displayAvatar:Any,mainProfileName:String,mainAvatar:Any,listenerProfile:JSONObject?,onListenerProfile:(JSONObject)->Unit,onSelectProfile:(String)->Unit,onGuestSave:(String,Int)->Unit,onProfileContinue:()->Unit,
    spectrum:PcmSpectrum,panel:String?,panelPinned:Boolean,onPin:()->Unit,forecast:JSONObject?,lyrics:String?,cep:String,api:HouseMixClient,services:NativeServices,account:JSONObject?,onAccount:(JSONObject)->Unit,onLogout:()->Unit,onPanel:(String?)->Unit,onCepSaved:(String,JSONObject)->Unit,scheduleOpening:Boolean,interactionReturn:Int,channelOpening:Screen?,syncStatus:SyncStatus, mosaicContent:(@Composable ()->Unit)?=null,adOverlay:Boolean=false,pauseAdOpen:Boolean=false,adEnding:Boolean=false,catalogProfile:String="",catalogPlaying:Boolean=false,onCatalogEpisode:(JSONObject)->Unit={},onExitApp:()->Unit={}
) {
    val accent = remember(payload) {
        val colors=payload?.optJSONObject("playerColors")
        val raw=colors.str("dominantColor").ifBlank{colors.str("homeAccent")}.ifBlank{colors.str("primary")}.ifBlank{colors.str("accent")}
        runCatching{Color(android.graphics.Color.parseColor(raw))}.getOrElse{
            nexoStationAccent()
        }
    }
    val currentWeather=forecast?.optJSONObject("current") ?: weather
    val weatherAlert18=R18WeatherAlert(nativeWeatherAlert16(currentWeather))
    val focus=remember(screen){FocusRequester()}
    val catalogBackFocus=remember{FocusRequester()}
    var catalogFocusReady by remember(screen){mutableStateOf(screen!=Screen.CATALOG)}
    val homeSurface=screen==Screen.HOME
    val screenMotion=remember(if(homeSurface)Screen.HOME else screen){Animatable(0f)}
    LaunchedEffect(screen,leavingScreen){screenMotion.animateTo(if(leavingScreen&&screen!=Screen.PROFILE)0f else 1f,tween(if(leavingScreen)220 else 300))}
    val trayFocus=remember{FocusRequester()}
    var trayOpen by remember(screen){mutableStateOf(false)}
    LaunchedEffect(screen,selected?.id,inputSerial,panel,interaction,notice){if(panel==null&&!interaction&&notice==null&&screen==Screen.VIDEO&&selected?.name?.let{it.contains("cast",true)||it.contains("podcast",true)}==true){delay(3000);if(trayOpen){trayOpen=false;onVideoTrayFocus(false);runCatching{focus.requestFocus()}}}}
    LaunchedEffect(screen,controls,panel,interaction,panelPinned){if(screen !in listOf(Screen.VIDEO,Screen.AUDIO)||!controls||(panel!=null&&!panelPinned)||interaction){trayOpen=false;onVideoTrayFocus(false)}}
    val rail=remember{List(5){FocusRequester()}}
    val profileSwitchFocus=remember{FocusRequester()}
    var profileRailFocused by remember{mutableStateOf(false)}
    val programFocus=remember{FocusRequester()}
    val searchFocus=remember{FocusRequester()}
    val clockFocus=remember{FocusRequester()}
    val backFocus=remember{FocusRequester()}
    val channelUp=remember{FocusRequester()}
    val channelDown=remember{FocusRequester()}
    val sparkFocus=remember{FocusRequester()}
    val chatEntryFocus=remember{FocusRequester()}
    val passiveChatFocus=remember{FocusRequester()}
    var chatHasFocus by remember{mutableStateOf(false)}
    val catalogEntryFocus=remember{FocusRequester()}
    val chatAvailable=panel=="chat"&&screen in listOf(Screen.HOME,Screen.AUDIO,Screen.VIDEO)&&!pauseAdOpen&&!adOverlay&&notice==null&&!interaction
    val presenterShift by animateFloatAsState(if(panel in listOf("lyrics","chat","poll","weather","history","battle")&&screen in listOf(Screen.HOME,Screen.AUDIO))1f else 0f,tween(700,easing=FastOutSlowInEasing),label="v26PresenterShift")
    val bannerFocus=remember{FocusRequester()}
    val bannerQrFocus=remember{FocusRequester()}
    var bannerQrHadFocus by remember{mutableStateOf(false)}
    val likeFocus=remember{FocusRequester()}
    var nexoV7CoverFocused by remember(screen){mutableStateOf(false)}
    val modal=(panel!=null&&!panelPinned)||notice!=null||interaction||adOverlay||pauseAdOpen
    val panelAllowsNavigation=panel==null||panelPinned||panel=="schedule"
    val interactionBox=panel in listOf("lyrics","chat","poll","weather","history","battle")
    val cleanInteraction=screen in listOf(Screen.AUDIO,Screen.VIDEO)&&(interaction||interactionBox)
    var cleanChromeHidden by remember(screen){mutableStateOf(false)}
    LaunchedEffect(cleanInteraction){if(cleanInteraction){delay(1000L);cleanChromeHidden=true}else cleanChromeHidden=false}
    val cleanChrome by animateFloatAsState(if(cleanChromeHidden&&!(screen==Screen.AUDIO&&!controls))0f else 1f,tween(450,easing=FastOutSlowInEasing),label="r17CleanChrome")
    val channelSchedule=panel=="schedule"&&screen in listOf(Screen.AUDIO,Screen.VIDEO)&&mosaicContent==null
    val scheduleOverlay=panel=="schedule"&&!channelSchedule
    var scheduleWasOpen by remember{mutableStateOf(false)}
    LaunchedEffect(channelSchedule){if(channelSchedule)scheduleWasOpen=true else if(scheduleWasOpen){scheduleWasOpen=false;withFrameNanos{};runCatching{programFocus.requestFocus()}}}
    var scheduleFromRail by remember{mutableStateOf(false)}
    val scheduleFocus=remember{FocusRequester()}
    LaunchedEffect(screen,banner,bannerLink,panel,interaction,notice){onBannerQr(false)}
    val reportStaticAd=LocalNativeAdMetric.current
    val homeBackgroundAd=screen==Screen.HOME&&backgroundAd.isNotBlank()
    val focusManager=LocalFocusManager.current
    val audioCompact=screen==Screen.AUDIO&&!controls&&(panel==null||interactionBox)&&notice==null
    // The compact track exits in 350 ms; keep the transport hidden until it is gone.
    var audioFooterReady by remember(screen){mutableStateOf(screen!=Screen.AUDIO||controls)}
    LaunchedEffect(screen,controls){
        if(screen!=Screen.AUDIO)audioFooterReady=true
        else if(!controls)audioFooterReady=false
        else if(!audioFooterReady){delay(500L);audioFooterReady=true}
    }
    LaunchedEffect(audioCompact,adOverlay){if((audioCompact&&!videoPrompt&&!chatHasFocus&&!interaction&&panel==null)||adOverlay)focusManager.clearFocus(force=true)}
    var homeFocusSuppressed by remember{mutableStateOf(false)}
    var adInput by remember{mutableIntStateOf(inputSerial)}
    LaunchedEffect(homeBackgroundAd){if(homeBackgroundAd){homeFocusSuppressed=true;focusManager.clearFocus(force=true);adInput=inputSerial}else if(homeFocusSuppressed){focusManager.clearFocus(force=true);adInput=inputSerial}}
    LaunchedEffect(inputSerial,screen,homeBackgroundAd){if(screen!=Screen.HOME)homeFocusSuppressed=false else if(!homeBackgroundAd&&homeFocusSuppressed&&inputSerial!=adInput){homeFocusSuppressed=false;withFrameNanos{};runCatching{focus.requestFocus()}}}
    val watchScreen=screen==Screen.AUDIO||screen==Screen.VIDEO
    val v21Podcast=screen==Screen.VIDEO&&(youtubeVideoId(selected?.url.orEmpty())!=null||selected?.name?.let{it.contains("cast",true)||it.contains("podcast",true)}==true)
    val encourage by rememberInteractivePrompt(!v21Podcast&&watchScreen&&controls&&panel==null&&!interaction&&notice==null&&!leavingScreen&&channelOpening==null,inputSerial)
    LaunchedEffect(encourage,videoPrompt,interaction,panel,v21Podcast,controls,adOverlay,notice){if(!v21Podcast&&videoPrompt&&!controls&&!adOverlay&&!interaction&&panel==null&&notice==null){repeat(4){withFrameNanos{};val accepted:Any?=runCatching{sparkFocus.requestFocus()}.getOrNull();if(accepted!=null&&accepted!=false)return@LaunchedEffect;delay(60L)}}}
    val ready=station!=null||failure!=null
    var restoredInteraction by remember { mutableIntStateOf(interactionReturn) }
    LaunchedEffect(screen,ready,modal,if(watchScreen)controls else true,interactionReturn,audioFooterReady) {
        if(screen==Screen.CATALOG)return@LaunchedEffect
        if(ready&&!modal&&!chatHasFocus&&!homeBackgroundAd&&!homeFocusSuppressed&&(!watchScreen||controls)&&(screen!=Screen.AUDIO||audioFooterReady)){val restore=interactionReturn!=restoredInteraction;if(restore)restoredInteraction=interactionReturn;val target=if(restore&&!v21Podcast&&(screen==Screen.HOME||watchScreen)&&!(NexoTvParity.enabled&&watchScreen&&controls))sparkFocus else focus;repeat(3){withFrameNanos{};val accepted:Any?=runCatching{target.requestFocus()}.getOrNull();if(accepted!=null&&accepted!=false)return@LaunchedEffect;delay(60L)}}
    }
    val homeInvite by rememberInteractivePrompt(screen==Screen.HOME&&!homeBackgroundAd&&!interaction&&panel==null&&notice==null,inputSerial)
    val homeBannerVisible=screen==Screen.HOME&&!homeBackgroundAd&&!interaction&&safeImage(banner)!=null
    val bannerMotion=animateFloatAsState(if(homeBannerVisible)1f else 0f,tween(if(homeBannerVisible)550 else 350),label="homeBannerMotion")
    val homeChrome=animateFloatAsState(if(homeBackgroundAd)0f else 1f,tween(350),label="homeAdChrome")
    LaunchedEffect(homeBannerVisible){if(!homeBannerVisible)onBannerQr(false)}
    LaunchedEffect(bannerQr,homeBannerVisible){if(bannerQr&&homeBannerVisible){bannerQrHadFocus=true;withFrameNanos{};withFrameNanos{};runCatching{bannerQrFocus.requestFocus()}}else if(bannerQrHadFocus){bannerQrHadFocus=false;if(homeBannerVisible){withFrameNanos{};runCatching{bannerFocus.requestFocus()}}}}
    val scheduleDate=LocalDate.now(brasilia)
    val programRows=remember(payload){payload.rows("programas")}
    val scheduleKey=remember(programRows){programRows.map{it.toString()}}
    val scheduleGrid by produceState<List<List<Segment>>?>(null,scheduleKey,scheduleDate){value=withContext(Dispatchers.Default){(0..6).map{d->programRows.flatMap{segments(it,scheduleDate.plusDays(d.toLong()))}}}}
    LaunchedEffect(scheduleOpening){if(scheduleOpening){withFrameNanos{};onPanel("schedule")}}
    val sourceTrack=incomingDisplayTrack?.takeIf{it.str("titulo").isNotBlank()}
    // V34.2: NativeActivity supplies verified or delayed estimated metadata.
    // Raw source is only used outside native playback, or for the idle Home preview.
    val nativeLive=selected!=null&&youtubeVideoId(selected.url)==null
    val displayTrack=if(NexoTvParity.enabled&&screen==Screen.CATALOG) track?.takeIf{it.str("titulo").isNotBlank()} ?: sourceTrack ?: nativeDisplayMetadata(payload) else if(NexoTvParity.enabled && (homeSurface||screen==Screen.AUDIO||screen==Screen.VIDEO)) track?.takeIf{it.str("titulo").isNotBlank()} ?: sourceTrack else if(nativeLive)track?.takeIf{it.str("titulo").isNotBlank()} ?: if(homeSurface&&!playing)sourceTrack else null else sourceTrack ?: if(homeSurface)nativeDisplayMetadata(payload) else null
    val unconfirmedDisplay=displayTrack!=null && (track==null || !syncStatus.metadataConfirmed)
    val rawNexoCover =if(isNativeBreak(displayTrack)) "" else displayTrack.str("capa").takeUnless{url->payload.rows("apresentadores").any{it.str("foto").isNotBlank()&&it.str("foto").substringBefore("?")==url.substringBefore("?")}}.orEmpty()
    val title=if(isNativeBreak(displayTrack)) "Intervalo comercial" else displayTrack.str("titulo").ifBlank{"Ao vivo"}
    val artist=if(isNativeBreak(displayTrack)) "" else displayTrack.str("artista")
    val headerArtist=artist
    val people=remember(payload){payload.rows("apresentadores").associateBy{it.str("id")}}
    val presenters=remember(program,people,presenter){program.strings("apresentadores_ids").ifEmpty{listOf(program.str("apresentador_id"))}.mapNotNull{people[it]}.ifEmpty{listOfNotNull(presenter)}}
    val nexoMusicArtist=artist.substringBefore(" · Dados da rádio").substringBefore(" - Dados da rádio").trim()
    val nexoMusicValid=title.isNotBlank()&&nexoMusicArtist.isNotBlank()&&!isNativeBreak(displayTrack)&&!title.contains("intervalo",true)&&!title.equals("Ao vivo",true)
    val nexoInvalidImages=(presenters.map{it.str("foto")}+listOf(station?.logoUrl.orEmpty(),payload?.optJSONObject("empresa").str("logo"),payload?.optJSONObject("empresa").str("logo_url"))).map{it.substringBefore("?")}.filter{it.isNotBlank()}.toSet()
    val nexoCoverCandidate=rawNexoCover.takeUnless{it.substringBefore("?") in nexoInvalidImages}.orEmpty()
    val resolvedCover=nexoResolvedImage(title,nexoMusicArtist,nexoCoverCandidate,nexoMusicValid,nexoInvalidImages,false)
    val coverPrimary14=resolvedCover
    val coverFallbackArtist14=nexoResolvedImage(title,nexoMusicArtist,"",NexoTvParity.enabled&&nexoMusicValid&&coverPrimary14.isBlank(),nexoInvalidImages,true)
    val cover=if(NexoTvParity.enabled)coverPrimary14.ifBlank{coverFallbackArtist14}.ifBlank{station?.logoUrl.orEmpty()} else resolvedCover.ifBlank{safeImage(nexoCoverCandidate).orEmpty()}
    val nexoPayloadMusic=payload?.optJSONObject("musicData")
    val nexoPayloadArtist=payload.str("musicDeezerArtistImg").takeIf{nexoPayloadMusic.str("titulo").equals(title,true)&&nexoPayloadMusic.str("artista").equals(nexoMusicArtist,true)}.orEmpty()
    val nexoArtistCandidate=listOf(artistArtwork,nexoPayloadArtist).firstOrNull{safeImage(it)!=null&&it.substringBefore("?") !in nexoInvalidImages&&it.substringBefore("?")!=nexoCoverCandidate.substringBefore("?")} .orEmpty()
    val backgroundEnabled=!catalogPlaying&&nexoMusicValid&&(screen==Screen.AUDIO||screen==Screen.SCHEDULE)&&mosaicContent==null
    val smartKey=nexoBackgroundKey(nexoMusicArtist)
    val smartSpec=smartBackgrounds[smartKey]?:nexoReadBackground(payload)?.takeIf{it.key==smartKey}
    // R23: an existing but unusable list must not prevent trying a landscape source.
    val excludedBackground=nexoInvalidImages+setOf(nexoCoverCandidate.substringBefore("?"))+if(coverFallbackArtist14.isNotBlank()&&cover==coverFallbackArtist14)emptySet() else setOf(cover.substringBefore("?"))
    val smartPool=remember(smartSpec,nexoArtistCandidate,excludedBackground,nexoMusicArtist){
        val primary=if(R20BackgroundPolicy.isDuo(nexoMusicArtist))listOf(NexoBackgroundImage(R20BackgroundPolicy.duoPhoto,"Mais Goiás / divulgação")) else smartSpec?.images.orEmpty()+listOfNotNull(nexoArtistCandidate.takeIf{it.isNotBlank()&&!positivaCollab(nexoMusicArtist)}?.let{NexoBackgroundImage(it,"",r28IsDeezerPortrait(it)&&it==nexoPayloadArtist)})
        primary.filter{it.url.substringBefore("?") !in excludedBackground&&R20BackgroundPolicy.allowed(nexoMusicArtist,it.url)}.distinctBy{it.url}
    }
    val smartFrame=nexoBackgroundFrame(smartKey,nexoMusicArtist,smartPool,excludedBackground,backgroundEnabled)
    val albumGradient=nexoCoverGradient(cover,smartSpec?.takeIf{it.title.equals(title,true)}?.palette.orEmpty(),backgroundEnabled)
    var positivaStablePalette by remember{mutableStateOf<List<Color>>(emptyList())}
    LaunchedEffect(title,artist,albumGradient,backgroundEnabled,nexoMusicValid){if(NexoTvParity.enabled){if(albumGradient.isNotEmpty()&&backgroundEnabled&&nexoMusicValid)positivaStablePalette=albumGradient else{delay(3500);positivaStablePalette=emptyList()}}}
    val effectivePalette=if(NexoTvParity.enabled){val target=if(backgroundEnabled&&positivaStablePalette.isNotEmpty())positivaStablePalette else nexoStationPalette(accent);listOf(androidx.compose.animation.animateColorAsState(target.first(),tween(450),label="positivaGradientA").value,androidx.compose.animation.animateColorAsState(target.getOrElse(1){target.first()},tween(450),label="positivaGradientB").value,androidx.compose.animation.animateColorAsState(target.getOrElse(2){Color(0xFF111114)},tween(450),label="positivaGradientC").value)}else albumGradient
    var presenterIndex by remember(program.str("id"),presenters.map{it.str("id")}){mutableIntStateOf(0)}
    LaunchedEffect(program.str("id"),presenters.map{it.str("id")},audioCompact){if(presenters.size>1)while(true){delay(if(audioCompact)15000L/presenters.size else 4000L);presenterIndex=(presenterIndex+1)%presenters.size}}
    val activePresenter=presenters.getOrNull(presenterIndex)
    val portraitContext=androidx.compose.ui.platform.LocalContext.current
    val portraitUrls=remember(presenters){presenters.map{it.str("foto")}.filter{safeImage(it)!=null}.distinct()}
    LaunchedEffect(portraitUrls){portraitUrls.forEach{url->coil.Coil.imageLoader(portraitContext).enqueue(coil.request.ImageRequest.Builder(portraitContext).data(url).size(768,972).build())}}
    val reminderContext=androidx.compose.ui.platform.LocalContext.current
    val reminderPrefs=remember{reminderContext.getSharedPreferences("native_tv_settings",0)}
    val reminderProfile=account.str("id").ifBlank{guestName}
    var reminderText by remember{mutableStateOf("")}
    LaunchedEffect(payload,reminderProfile){while(true){val next=java.time.ZonedDateTime.now(brasilia).plusMinutes(5);val ids=reminderPrefs.getStringSet("reminders:"+reminderProfile,emptySet()).orEmpty();payload.rows("programas").filter{it.str("id") in ids&&occurs(it,next.toLocalDate())&&it.str("horario_inicio").take(5)==next.format(DateTimeFormatter.ofPattern("HH:mm"))}.firstOrNull()?.let{p->val key="reminder-sent:"+reminderProfile+":"+p.str("id");if(reminderPrefs.getString(key,"")!=next.toLocalDate().toString()){reminderPrefs.edit().putString(key,next.toLocalDate().toString()).apply();reminderText=p.str("nome")+" começa em 5 minutos.";delay(12000);reminderText=""}};delay(10000)}}
    val logo=station?.logoUrl
    val youtubeId=remember(selected?.url){youtubeVideoId(selected?.url.orEmpty())}
    TvViewport(Modifier.background(Color.Black)) { u ->
        Box(Modifier.fillMaxSize().clipToBounds().background(Color.Black)) {
            val watch=screen==Screen.VIDEO||screen==Screen.AUDIO
            if(!catalogPlaying&&mosaicContent==null && screen!=Screen.VIDEO) {
                Box(Modifier.fillMaxSize().drawWithCache{
                    val brush=if(screen==Screen.HOME)Brush.linearGradient(0f to accent,.22f to androidx.compose.ui.graphics.lerp(accent,Color.Black,.52f),.56f to Color(0xFF141012),1f to Color(0xFF080809),start=Offset(-size.width*.12f,0f),end=Offset(size.width*.91f,size.height)) else Brush.linearGradient(if(NexoTvParity.enabled||backgroundEnabled&&effectivePalette.isNotEmpty())effectivePalette else if(NexoTvParity.enabled)nexoStationPalette(accent) else listOf(accent,Color(red=accent.red*.56f,green=accent.green*.56f,blue=accent.blue*.56f),Color(0xFF111114)))
                    onDrawBehind{drawRect(brush)}
                })
                if(homeSurface||screen==Screen.AUDIO||screen==Screen.SCHEDULE) {
                    val artistPhoto=smartFrame.photo?.url.orEmpty()
                    val showArtist=screen!=Screen.HOME&&smartFrame.visible
                    val softWipe=screen==Screen.AUDIO&&audioCompact
                    val artistFade=animateFloatAsState(if(showArtist&&artistPhoto.isNotBlank()&&smartFrame.bitmap!=null)1f else 0f,tween(if(softWipe)2100 else 2000,easing=if(softWipe)LinearEasing else FastOutSlowInEasing),label="artistFade")
                    if(!softWipe&&screen!=Screen.HOME)R19ArtistLayer(smartFrame.bitmap,artistFade.value,false,accent)
                    val credit=R27Rules.visibleCredit(smartFrame.photo?.credit.orEmpty())
                     if(homeSurface) Crossfade(backgroundAd,animationSpec=tween(700),label="backgroundAd"){url->if(url.isNotBlank()){
                         val zoom=remember(url){Animatable(1f)}
                         LaunchedEffect(url){zoom.snapTo(1f);zoom.animateTo(1.04f,tween(15000,easing=LinearEasing))}
                         AsyncImage(safeImage(url),null,Modifier.fillMaxSize().graphicsLayer{scaleX=zoom.value;scaleY=zoom.value},contentScale=ContentScale.Crop,onSuccess={if(url==backgroundAd)reportStaticAd("background_ads",url,"impression")})
                     }}
                    val presenterX by animateFloatAsState(if(audioCompact&&NexoTvParity.enabled)576f else 1152f,tween(650,easing=FastOutSlowInEasing),label="compactPresenterX")
                    val interativaPresenterX by animateFloatAsState(if(audioCompact)499f else 998f,tween(650,easing=FastOutSlowInEasing),label="interativaCompactPresenterX")
                    if(screen==Screen.AUDIO&&activePresenter.str("nome").isNotBlank()) AnimatedVisibility(audioCompact,enter=fadeIn(tween(850,easing=FastOutSlowInEasing))+slideInHorizontally(tween(850,easing=FastOutSlowInEasing)){it/8},exit=fadeOut(tween(500)),modifier=Modifier.fillMaxSize()){
                        R17PresenterOutline(u,activePresenter.str("nome"),Modifier.fillMaxSize().graphicsLayer{alpha=if(softWipe)1f else 1f-artistFade.value})
                    }
                    if(screen==Screen.AUDIO||(!NexoTvParity.enabled&&(screen==Screen.HOME||screen==Screen.SCHEDULE))) AnimatedVisibility(!homeSurface||backgroundAd.isBlank(),modifier=if(!NexoTvParity.enabled&&screen in listOf(Screen.HOME,Screen.AUDIO))u.at(interativaPresenterX-(interativaPresenterX-499f)*presenterShift*(if(audioCompact)0f else 1f),34,922,1166).graphicsLayer{alpha=1f}else u.at(presenterX-(presenterX-576f)*presenterShift*(if(audioCompact)0f else 1f),108,768,972).graphicsLayer{alpha=if(audioCompact&&!softWipe)1f-artistFade.value else 1f},enter=fadeIn(tween(650))+slideInHorizontally(tween(650)){it/10},exit=fadeOut(tween(500))){AnimatedPresenter(u,activePresenter.str("foto"),Modifier.fillMaxSize().then(nexoV19PresenterDrift(u,screen==Screen.HOME||screen==Screen.AUDIO)).then(if(screen==Screen.AUDIO)loteAudioMotion(u,200,leavingScreen,1) else Modifier),bottomAligned=!NexoTvParity.enabled&&screen in listOf(Screen.HOME,Screen.AUDIO),homeMotion=homeSurface)}
                    if(audioCompact&&activePresenter.str("nome").isNotBlank()) R17PresenterSeal(u,activePresenter,u.at(105,605,580,78).graphicsLayer{alpha=if(softWipe)1f else 1f-artistFade.value})
                    if(softWipe)R19ArtistLayer(smartFrame.bitmap,artistFade.value,true,accent)
                    if(credit.isNotBlank()&&backgroundAd.isBlank()&&!adOverlay&&!pauseAdOpen)Copy(credit,u,16,400,u.at(96,180,1650,48).graphicsLayer{alpha=artistFade.value},lines=2)
                    if(screen!=Screen.HOME)Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent,Color.Transparent,Color.Black.copy(alpha=.78f)))))
                }
            }
            if(!catalogPlaying&&mosaicContent==null && screen!=Screen.VIDEO){
                val catalogShade by animateFloatAsState(if(screen==Screen.CATALOG)1f else 0f,tween(550,easing=FastOutSlowInEasing),label="catalogShade")
                if(catalogShade>.001f)Box(Modifier.fillMaxSize().graphicsLayer{alpha=catalogShade}.drawBehind{
                    drawRect(Color(0xFF09090B))
                    drawRect(Brush.radialGradient(listOf(accent.copy(alpha=.75f),accent.copy(alpha=.18f),Color.Transparent),center=androidx.compose.ui.geometry.Offset(size.width*.075f,size.height*.065f),radius=size.width*(.22f+.24f*catalogShade)))
                })
            }
            if(mosaicContent==null && screen==Screen.VIDEO && (!adOverlay||adEnding)) {
                if(youtubeId!=null){
                    val embeddedBounds=Modifier.fillMaxSize()
                    NativeYoutubeEmbed(youtubeId,embeddedBounds,youtubeRequested,false,onYoutubePlaying,onYoutubeError)
                    Box(Modifier.fillMaxSize().alpha(chrome).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha=.64f),Color.Transparent,Color.Transparent,Color.Black.copy(alpha=.78f)))))
                }else{
                AndroidView(factory={ctx->PlayerView(ctx).apply{useController=false;this.player=player;isFocusable=false;isFocusableInTouchMode=false;descendantFocusability=android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS}},modifier=Modifier.fillMaxSize(),onReset={it.player=null},onRelease={it.player=null},update={it.player=player})
                Box(Modifier.fillMaxSize().alpha(chrome).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha=.7f),Color.Transparent,Color.Transparent,Color.Black.copy(alpha=.85f)))))
                }
            }
            if(!ready && screen==Screen.HOME){ NexoHomeLoading(u) } else if(!ready) {
                Artwork(logo,u.at(830,340,260,190))
                Copy("Carregando…",u,32,500,u.at(710,570,500,60),align=TextAlign.Center)
            } else if(failure!=null) {
                Copy(failure,u,35,500,u.at(100,300,1500,70))
                GlassButton(u,"Tentar novamente",u.at(100,400,330,64).focusRequester(focus),onClick=onRetry)
            } else {
                if(mosaicContent!=null) {
                    CompositionLocalProvider(LocalNexoV8GuestLogin provides {onNotice(NEXO_V8_LOGIN)},LocalControlsEnabled provides (!modal&&!leavingScreen)){mosaicContent()}
                } else CompositionLocalProvider(LocalControlsEnabled provides (!modal&&!leavingScreen&&!homeBackgroundAd&&!homeFocusSuppressed&&!audioCompact)) {
                Box(Modifier.fillMaxSize().graphicsLayer{alpha=if(watch)1f else screenMotion.value;translationY=if(watch)0f else (1f-screenMotion.value)*u.space(18).toPx()}){
                if(!catalogPlaying&&!watch && screen!=Screen.PROFILE && (screen!=Screen.HOME||payload!=null)) CompositionLocalProvider(LocalControlsEnabled provides (LocalControlsEnabled.current&&catalogFocusReady)){Box(Modifier.fillMaxSize().zIndex(4f)){Header(u,logo,if(homeSurface&&nexoIsInterval(displayTrack))"INTERVALO" else title,if(homeSurface&&nexoIsInterval(displayTrack))program.str("nome") else artist,cover,playing,accent,screen,currentWeather,if(screen==Screen.HOME) Modifier.focusRequester(focus).r24SpatialFocusProperties{down=rail[0];right=searchFocus} else Modifier,spectrum,onToggle,{onOpen(Screen.SEARCH)},{onPanel("cep")},Modifier.focusRequester(searchFocus).r24SpatialFocusProperties{if(screen==Screen.HOME)left=focus;right=clockFocus;if(chatAvailable)down=chatEntryFocus else if(screen==Screen.CATALOG)down=catalogEntryFocus},Modifier.focusRequester(clockFocus).r24SpatialFocusProperties{left=searchFocus;down=if(chatAvailable)chatEntryFocus else if(screen==Screen.CATALOG)catalogEntryFocus else if(homeBackgroundAd)rail[0] else sparkFocus},onClockPeek={},positivaLoading=NexoTvParity.enabled&&buffering,weatherAlert18=weatherAlert18)}}
                if(screen==Screen.HOME && payload==null){NexoHomeLoading(u)} else if(screen==Screen.HOME) {
                    Box(u.at(96,254,102,432).zIndex(2f).background(glass,CircleShape).border(u.space(1),Color.White.copy(alpha=.16f),CircleShape))
                    Column(Modifier.offset(u.space(108),u.space(272)).zIndex(2f),verticalArrangement=Arrangement.spacedBy(u.space(4))) {
                        fun route(i:Int)=Modifier.focusRequester(rail[i]).r24SpatialFocusProperties{
                            up=if(i==0)focus else rail[i-1]
                            down=if(i==4){if(homeBackgroundAd)rail[0] else if(homeBannerVisible)bannerFocus else sparkFocus}else rail[i+1]
                            right=if(i==4&&account!=null&&!homeBackgroundAd)profileSwitchFocus else if(homeBackgroundAd)focus else programFocus
                        }
                        RailItem(u,"audio","Ouvir",accent,route(0),loading=channelOpening==Screen.AUDIO){onOpen(Screen.AUDIO)}
                        RailItem(u,"video","Assistir",accent,route(1),loading=channelOpening==Screen.VIDEO){onOpen(Screen.VIDEO)}
                        RailItem(u,"catalog","On Demand",accent,route(2)){onOpen(Screen.CATALOG)}
                        RailItem(u,"calendar","Grade de programação",accent,route(3),loading=scheduleOpening&&scheduleFromRail){scheduleFromRail=true;onOpen(Screen.SCHEDULE)}
                        if(account==null)RailItem(u,"user","Olá, $guestName",accent,route(4),avatar=displayAvatar){onOpen(Screen.PROFILE)}
                         else Row(Modifier.onFocusChanged{profileRailFocused=it.hasFocus}.focusGroup().background(if(profileRailFocused)glass else Brush.linearGradient(listOf(Color.Transparent,Color.Transparent)),CircleShape),verticalAlignment=Alignment.CenterVertically){
                             RailItem(u,"user","Olá, $guestName",accent,route(4),avatar=displayAvatar,expanded=profileRailFocused){onMyArea()}
                             AnimatedVisibility(profileRailFocused,enter=expandHorizontally(tween(200))+fadeIn(tween(180)),exit=shrinkHorizontally(tween(180))+fadeOut(tween(150))){
                                 GlassButton(u,"",Modifier.padding(start=u.space(14),end=u.space(25)).size(u.space(50)).focusRequester(profileSwitchFocus).r24SpatialFocusProperties{left=rail[4];up=rail[3];right=rail[3];down=sparkFocus},icon="user"){onOpen(Screen.PROFILE)}
                             }
                         }
                    }
                    if(!homeBackgroundAd||homeChrome.value>.01f) CompositionLocalProvider(LocalControlsEnabled provides (!modal&&!leavingScreen&&!homeBackgroundAd&&!homeFocusSuppressed)){
                    R23HomeCards(u,program,activePresenter,stationName,accent,station?.ownerId,account,catalogProfile,services,smartBackgrounds,programFocus,rail[0],focus,if(homeBannerVisible)bannerFocus else sparkFocus,LocalControlsEnabled.current&&!catalogPlaying,{onOpen(Screen.AUDIO)},{onOpen(Screen.CATALOG)},onCatalogEpisode,Modifier.graphicsLayer{alpha=homeChrome.value})
                    }
                    if(safeImage(banner)!=null) {
                        val model:Any?=if(BuildConfig.STATION_SLUG=="positivafm"&&banner.substringBefore("?")=="https://qazvgmgdidjhbvcuinpy.supabase.co/storage/v1/object/public/comercial/452ebd1e-61a0-42dd-bf80-231a3f426c83/player-ads/00198081-b99d-4548-8561-ff953209d17a.png") R.drawable.home_hotpark else safeImage(banner)
                        var bannerFocused by remember{mutableStateOf(false)}
                         var bannerAspect by remember(banner){mutableFloatStateOf(8f)}
                         val bannerHeight=(1120f/bannerAspect).coerceIn(40f,140f)
                         val bannerWidth=minOf(1120f,bannerHeight*bannerAspect)
                        Box(u.at((1920f-bannerWidth)/2f,972f-bannerHeight/2f,bannerWidth,bannerHeight).zIndex(1f).graphicsLayer{alpha=bannerMotion.value;translationY=(1f-bannerMotion.value)*u.space(24).toPx()}.focusRequester(bannerFocus)
                            .r24SpatialFocusProperties{up=rail[4];right=sparkFocus;canFocus=!modal&&homeBannerVisible}
                            .onFocusChanged{bannerFocused=it.isFocused}
                            .r27FocusRing(u,bannerFocused,20)
                            .clickable(enabled=!modal&&homeBannerVisible){if(safeImage(bannerLink)!=null)onBannerQr(!bannerQr)}){
                            if(model!=null)AsyncImage(model,"Banner publicitário",Modifier.fillMaxSize().clip(u.round(14)),contentScale=ContentScale.Fit,onSuccess={result->val image=result.result.drawable;if(image.intrinsicWidth>0&&image.intrinsicHeight>0)bannerAspect=(image.intrinsicWidth.toFloat()/image.intrinsicHeight).coerceIn(1f,28f);if(homeBannerVisible)onBannerImpression();android.util.Log.i("NexoAds","HOME_BANNER_VISIBLE")},onError={android.util.Log.w("NexoAds","HOME_BANNER_LOAD_FAILED",it.result.throwable)})
                        }
                        AnimatedVisibility(bannerQr&&safeImage(bannerLink)!=null,modifier=u.at(((1920f-bannerWidth)/2f-bannerHeight*1.15f-18f).coerceAtLeast(12f),972f-bannerHeight*0.65f,bannerHeight*1.15f,bannerHeight*1.15f).zIndex(3f),enter=fadeIn(tween(220)),exit=fadeOut(tween(180))){
                            var qrFocused by remember{mutableStateOf(false)}
                            Box(Modifier.fillMaxSize().focusRequester(bannerQrFocus).onFocusChanged{qrFocused=it.isFocused}.focusProperties{left=FocusRequester.Cancel;right=FocusRequester.Cancel;up=FocusRequester.Cancel;down=FocusRequester.Cancel}.r27FocusRing(u,qrFocused,12).background(glass,u.round(12)).clickable{onBannerQr(false)}.padding(u.space(6)),contentAlignment=Alignment.Center){
                                if(bannerLink.isNotBlank())NativeQr(bannerLink,Modifier.fillMaxSize().clip(u.round(4)),compact=true)
                            }
                        }
                        if(bannerQr)BackHandler{onBannerQr(false)}
                    }
                    if(homeBackgroundAd&&backgroundAdEndsAt>0L)HomeBackgroundCountdown(u,backgroundAdEndsAt,u.at(634,78,60,60))
                    // Version is displayed only on the profile screen.
                }
                if(watch) {
                    CompositionLocalProvider(LocalControlsEnabled provides (LocalControlsEnabled.current&&!cleanInteraction)){
                    Box(Modifier.fillMaxSize().graphicsLayer{alpha=cleanChrome;translationY=(1f-cleanChrome)*u.space(22).toPx()}) {
                    if(payload==null) NexoV8ChannelLoading(u,screen==Screen.AUDIO)
                    if(screen==Screen.AUDIO) {
                        var compactReady by remember{mutableStateOf(false)}
                        LaunchedEffect(controls){compactReady=false;if(!controls){delay(650L);compactReady=true}}
                        AnimatedVisibility(visible=controls,modifier=Modifier.fillMaxSize(),enter=slideInHorizontally(tween(850,easing=FastOutSlowInEasing)){-it/12}+fadeIn(tween(850)),exit=slideOutHorizontally(tween(850,easing=FastOutSlowInEasing)){-it/12}+fadeOut(tween(850))){Box(Modifier.fillMaxSize()){
 
                        NativeLike(u,services,account,station?.ownerId.orEmpty(),title,displayTrack.str("artista"),cover.ifBlank{logo.orEmpty()},u.at(100,296,440,440).then(loteAudioMotion(u,0,leavingScreen,-1)),Modifier.focusRequester(likeFocus).onFocusChanged{nexoV7CoverFocused=it.hasFocus}.r24SpatialFocusProperties{down=if(controls&&audioFooterReady&&(panelAllowsNavigation||interactionBox))channelUp else FocusRequester.Cancel;right=if(controls&&audioFooterReady&&!interaction&&(panelAllowsNavigation||interactionBox))sparkFocus else FocusRequester.Cancel;up=clockFocus},enabled=controls)
                        visualAd?.takeIf{controls&&it.str("placement")=="cover_ads"}?.let{creative->
                            NativePlacedAd(u,creative,u.at(100,296,440,440).then(loteAudioMotion(u,0,leavingScreen,-1)))
                        }
                        Column(u.at(582,376,625,330).then(loteAudioMotion(u,0,leavingScreen,-1)),verticalArrangement=Arrangement.spacedBy(u.space(18))) {
                            Copy("tocando",u,20,700,Modifier,color=accent)
                            if(track==null&&payload==null)NexoV8TrackLoading(u) else NativeTrackText(u,title.uppercase(),artist.uppercase(),50,27,u.space(4),2)
                            // Standard live audio renderer is used until PCM compatibility is confirmed on Fire TV.
                            
                        }
                    }}
                        AnimatedVisibility(visible=compactReady&&!controls,modifier=u.at(100,916,730,112),enter=slideInHorizontally(tween(900,easing=FastOutSlowInEasing)){-it/10}+fadeIn(tween(900)),exit=slideOutHorizontally(tween(750,easing=FastOutSlowInEasing)){-it/10}+fadeOut(tween(750))){
                            AnimatedContent(targetState=Triple(title,artist,cover),contentKey={it.first to it.second},transitionSpec={
                                (slideInHorizontally(tween(600,delayMillis=800,easing=FastOutSlowInEasing)){-it}+fadeIn(tween(600,delayMillis=800))) togetherWith (slideOutHorizontally(tween(600,easing=FastOutSlowInEasing)){-it}+fadeOut(tween(600)))
                            },label="compactTrackChange"){item->
                            Row(Modifier.fillMaxSize(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(22))){
                                Box(Modifier.size(u.space(112)).clip(u.round(16))){
                                    Artwork(item.third,Modifier.fillMaxSize(),scale=ContentScale.Crop)
                                    visualAd?.takeIf{!controls&&it.str("placement")=="cover_ads"}?.let{
                                        NativePlacedAd(u,it,Modifier.fillMaxSize(),interactive=false)
                                    }
                                }
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(4))){Copy("tocando",u,16,600,color=accent);Copy(item.first.uppercase(),u,26,700);Copy(item.second.uppercase(),u,19,400)}
                            }
                            }
                        }
                    }
                    // NEXO_FOCUS_V17_4: never link D-pad to a conditional node which is absent.
                    val videoMusicReady=r21VideoTrackWindow&&youtubeId==null&&title!="Ao vivo"&&!unconfirmedDisplay
                    val watchLikeAvailable=controls&&(screen==Screen.AUDIO||(screen==Screen.VIDEO&&videoMusicReady))
                    val watchFooterAvailable=controls&&(if(screen==Screen.AUDIO)audioFooterReady else chrome>.01f)&&(panelAllowsNavigation||interactionBox)
                    val watchClockAvailable=(screen==Screen.AUDIO||controls||chrome>.01f||playerError!=null)
                    val nexoV8Offline=screen==Screen.VIDEO&&playerError!=null&&(selected?.name?.let{it.contains("cast",true)||it.contains("podcast",true)}==true||youtubeId!=null)
                    if(nexoV8Offline) Box(Modifier.fillMaxSize().background(Color.Black),contentAlignment=Alignment.Center){Artwork(safeImage(selected?.coverUrl.orEmpty())?:logo,Modifier.fillMaxSize(),scale=ContentScale.Crop);Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.45f)));NexoV8OfflineMessage(u,36)}
                    if(nexoV8Offline||screen==Screen.AUDIO||screen==Screen.VIDEO) {
                        WatchHeader(u,logo,stationName,screen,accent,currentWeather,if(screen==Screen.VIDEO&&!nexoV8Offline) chrome else 1f,controls,displayAvatar,{onOpen(Screen.PROFILE)},{onPanel("cep")},Modifier.focusRequester(clockFocus).r24SpatialFocusProperties{down=if(chatAvailable)chatEntryFocus else if(watchLikeAvailable)likeFocus else if(watchFooterAvailable)focus else FocusRequester.Cancel;left=if(watchLikeAvailable)likeFocus else if(watchFooterAvailable)focus else FocusRequester.Cancel},onClockPeek={},channelLabel=if(screen==Screen.VIDEO&&(selected?.name?.let{it.contains("cast",true)||it.contains("podcast",true)}==true||youtubeId!=null))"Vídeo - Podcast" else "",offline=nexoV8Offline,weatherAlert18=weatherAlert18)
                    }
                    if(screen==Screen.VIDEO&&!nexoV8Offline&&!controls&&chrome<=.01f&&!cleanInteraction){
                        AnimatedVisibility(weatherAlert18.isNotBlank(),modifier=u.at(965,76,760,62),enter=fadeIn(tween(650)),exit=fadeOut(tween(650))){
                            CompositionLocalProvider(LocalControlsEnabled provides false){Clock(u,Modifier.fillMaxSize(),currentWeather,{}, {},weatherAlert18,accent)}
                        }
                    }
                    if(screen==Screen.VIDEO){
                        R21VideoTrackOverlay(u,videoMusicReady,controls,services,account,station?.ownerId.orEmpty(),title,artist,cover,accent,likeFocus,focus,clockFocus)
                        if(playing&&chrome>.01f&&!syncStatus.metadataConfirmed)android.util.Log.d("NexoSync","Metadata not confirmed")
                    }
                    if(screen==Screen.AUDIO && !interaction && panelAllowsNavigation){
                        val readySponsor=readyVisualUrl(sponsor,300,300)
                        val sponsorX by animateFloatAsState(if(audioCompact)1655f else if(chatAvailable)1190f else 1567f,tween(650,easing=FastOutSlowInEasing),label="compactSponsorX")
                        val sponsorY by animateFloatAsState(if(audioCompact)858f else if(chatAvailable)725f else 636f,tween(650,easing=FastOutSlowInEasing),label="compactSponsorY")
                        val sponsorSize by animateFloatAsState(if(audioCompact)228f else if(chatAvailable)190f else 283f,tween(650,easing=FastOutSlowInEasing),label="compactSponsorSize")
                        Crossfade(readySponsor,modifier=u.at(sponsorX,sponsorY,sponsorSize,sponsorSize).then(loteAudioMotion(u,400,leavingScreen,0)),animationSpec=tween(350),label="audioSponsor"){url->PlainVisual(url,Modifier.fillMaxSize(),300,300)}
                        visualAd?.takeIf{it.str("placement")=="naming_rights"}?.let{creative->
                            NativePlacedAd(u,creative,u.at(sponsorX,sponsorY,sponsorSize,sponsorSize).then(loteAudioMotion(u,400,leavingScreen,0)))
                        }
                    }
                    val hasTray=screen==Screen.VIDEO&&video.isNotEmpty()
                    val lift by animateDpAsState(u.space(if(hasTray&&trayOpen)145 else 0),tween(340),label="trayLift")
                    val trayY by animateDpAsState(u.space(if(trayOpen)875 else 1038),tween(340),label="trayY")
                    val programX by animateDpAsState(u.space(280),tween(350),label="programX")
                    val audioFooterAlpha by animateFloatAsState(if(controls&&audioFooterReady)1f else 0f,tween(260,easing=FastOutSlowInEasing),label="audioFooterAlpha")
                    val footerAlpha=if(screen==Screen.AUDIO)audioFooterAlpha else chrome
                    if((screen!=Screen.AUDIO||controls&&audioFooterReady)&&(!interaction && (panelAllowsNavigation||interactionBox) && (screen==Screen.AUDIO || chrome>.01f))) Row((if(channelSchedule)u.at(280,914,465,106) else u.nexoV7AgoraAt()).offset(y=-lift).alpha(footerAlpha),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(15))) {
                        Badge(u,"Agora",accent)
                        Column { Copy(program.str("nome"),u,26,700);Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(9))){Copy(program.str("horario_inicio").take(5)+" – "+program.str("horario_fim").take(5),u,18);NexoPresenterName15(u,activePresenter.str("nome"),18)} }
                    }
                    if((if(screen==Screen.AUDIO)controls&&audioFooterReady else chrome>.01f) && (panelAllowsNavigation||interactionBox)) {
                        NexoV7ChannelButton(u,"back",Modifier.offset(y=-lift).alpha(footerAlpha).focusRequester(backFocus).r24SpatialFocusProperties{right=focus;up=channelUp;down=channelDown},icon="left",enabled=controls){onBack()}
                        NexoV7ChannelButton(u,"play",Modifier.offset(y=-lift).alpha(footerAlpha).focusRequester(focus).r24SpatialFocusProperties{left=backFocus;up=channelUp;down=channelDown;right=programFocus},icon=if(playing)"pause" else "play",enabled=controls,loading=buffering){onToggle()}
                        NexoV7ChannelButton(u,"up",Modifier.offset(y=-lift).alpha(footerAlpha).focusRequester(channelUp).r24SpatialFocusProperties{down=focus;up=if(watchLikeAvailable)likeFocus else if(watchClockAvailable)clockFocus else FocusRequester.Cancel;left=backFocus;right=if(!interaction)programFocus else FocusRequester.Cancel},icon="up",enabled=controls){onChannel(1)}
                        NexoV7ChannelButton(u,"down",Modifier.offset(y=-lift).alpha(footerAlpha).focusRequester(channelDown).r24SpatialFocusProperties{up=focus;left=backFocus;right=if(!interaction)programFocus else FocusRequester.Cancel;down=if(hasTray&&watchFooterAvailable&&!interaction&&(!interactionBox||chatAvailable))trayFocus else FocusRequester.Cancel},icon="down",enabled=controls){onChannel(-1)}
                        if(!interaction&&!channelSchedule) NexoV7ChannelButton(u,"schedule",Modifier.alpha(footerAlpha).focusRequester(programFocus).r24SpatialFocusProperties{left=focus;right=if(v21Podcast)FocusRequester.Cancel else sparkFocus;up=clockFocus;down=if(hasTray&&watchFooterAvailable&&!interaction&&(!interactionBox||chatAvailable))trayFocus else FocusRequester.Cancel},icon="calendar",enabled=controls,loading=scheduleOpening){onOpen(Screen.SCHEDULE)}
                        if(hasTray&&!channelSchedule&&!interaction&&(!interactionBox||chatAvailable)){
                            Row(Modifier.offset(u.space(278),trayY).size(u.space(1320),u.space(180)).alpha(chrome).onFocusChanged{trayOpen=it.hasFocus;onVideoTrayFocus(it.hasFocus)}.focusGroup(),horizontalArrangement=Arrangement.spacedBy(u.space(22))){
                                video.forEachIndexed{index,ch->VideoChannelCard(u,safeImage(ch.coverUrl),ch.name,selected?.id==ch.id&&playing,controls,if(index==0)Modifier.focusRequester(trayFocus).r24SpatialFocusProperties{up=focus}else Modifier.r24SpatialFocusProperties{up=focus}){onVideo(ch)}}
                                if(video.size>1)VideoChannelCard(u,null,"Mosaico",false,controls,Modifier.r24SpatialFocusProperties{up=focus}){onMosaic()}
                            }
                        }
                    }
                    AnimatedVisibility(channelSchedule,modifier=u.at(770,890,1040,140),enter=slideInHorizontally(tween(320,easing=FastOutSlowInEasing)){it/5}+fadeIn(tween(260)),exit=slideOutHorizontally(tween(240)){it/5}+fadeOut(tween(200))){
                        CompositionLocalProvider(LocalControlsEnabled provides (!adOverlay&&notice==null)){R20UpcomingPrograms(u,payload,program,{onPanel(null)})}
                    }
                    }
                    }
                    if(cleanInteraction&&screen!=Screen.AUDIO&&screen!=Screen.VIDEO){Row(u.at(100,63,1000,90).alpha(1f-cleanChrome),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(25))){Artwork(logo,Modifier.size(u.space(90),u.space(90)));Copy(stationName,u,22,500);NexoV8AnimatedBadge(u,if(screen==Screen.VIDEO)"Vídeo" else "Áudio",accent)}}
                    val inviteAllowed=!channelSchedule&&!cleanInteraction&&(panelAllowsNavigation||interactionBox)&&!interaction&&!v21Podcast&&!adOverlay&&notice==null
                    R26ChannelInvitation(u,nexoStationAccent(accent),u.at(1693,890,164,164),inviteAllowed&&(videoPrompt||encourage))
                    if(!channelSchedule&&!cleanInteraction&&(panelAllowsNavigation||interactionBox) && !interaction&&!v21Podcast) {
                        val lift by animateDpAsState(u.space(if(screen==Screen.VIDEO&&trayOpen)145 else 0),tween(340),label="r17SparkLift")
                        val watchFooterAvailable=controls&&(if(screen==Screen.AUDIO)audioFooterReady else chrome>.01f)
                        val watchClockAvailable=screen==Screen.AUDIO||controls||chrome>.01f
                        val hasTray=screen==Screen.VIDEO&&video.isNotEmpty()
                        val sparkVisible=if(screen==Screen.AUDIO)controls&&audioFooterReady||videoPrompt&&panel==null else controls||videoPrompt&&panel==null
                        val sparkAlpha by animateFloatAsState(if(sparkVisible)1f else 0f,tween(400),label="sparkVisibility")
                        if(sparkVisible||sparkAlpha>.01f){
                            CompositionLocalProvider(LocalControlsEnabled provides (!adOverlay&&notice==null)){NexoV7ChannelButton(u,"spark",Modifier.alpha(if(videoPrompt&&!controls)1f else sparkAlpha).focusRequester(sparkFocus).r24SpatialFocusProperties{left=if(watchFooterAvailable&&!interaction)programFocus else FocusRequester.Cancel;up=if(chatAvailable)chatEntryFocus else if(watchClockAvailable)clockFocus else FocusRequester.Cancel;down=if(hasTray&&watchFooterAvailable&&!interaction&&(!interactionBox||chatAvailable))trayFocus else FocusRequester.Cancel},icon="spark",accent=accent,enabled=sparkVisible){onInteraction()}}
                        }
                    }
                    
                }
                if(screen==Screen.SCHEDULE) Schedule(u,payload,program,accent,focus,onBack,account.str("id").ifBlank{guestName},scheduleGrid)
                if(screen==Screen.CATALOG) {
                    NexoV18Catalog(u,payload,api,services,station?.ownerId,account,catalogProfile,accent,!catalogPlaying&&notice==null&&(panel==null||panel=="chat"&&panelPinned)&&!leavingScreen&&!adOverlay,onBack,onCatalogEpisode,playingEpisode=catalogPlaying,entryFocus=catalogEntryFocus,approvedBackgrounds=smartBackgrounds)
                    LaunchedEffect(Unit){catalogFocusReady=true}
                }
                if(screen==Screen.PROFILE) {
                    if(profileLoading) NexoProfileSkeleton(u,account!=null)
                    else if(account!=null) NativeAuthenticatedProfiles(u,logo,accent,focus,mainProfileName,mainAvatar,listenerProfile,station?.ownerId,account,services,onListenerProfile,onSelectProfile,onProfileContinue,onLogout,leavingScreen,directMyArea,directAreaProfileId)
                    else NativeProfiles(u,logo,accent,focus,entryPending,guestName,guestAvatar,onProfileContinue,onGuestSave,
                        onConnect={onPanel("pair")},account=null,onLogout=onLogout,leaving=leavingScreen)
                }
                }
                }
                if(screen in listOf(Screen.AUDIO,Screen.VIDEO)&&splashSponsor!=null)
                    NativePlacedAd(u,splashSponsor,u.at(825,464,270,152).zIndex(11f),interactive=false)
                // NEXO_POS_HOME_SPARK_FIXED
                if(screen==Screen.HOME&&!homeBackgroundAd&&!interaction&&panel==null&&notice==null)NativeInteractionInvitation(u,nexoStationAccent(accent),u.at(1693,890,164,164),homeInvite)
                if(screen==Screen.HOME&&(!homeBackgroundAd||homeChrome.value>.01f)) GlassButton(u,"",u.at(1737,934,76,76).graphicsLayer{alpha=homeChrome.value}.focusRequester(sparkFocus).r24SpatialFocusProperties{left=if(homeBannerVisible)bannerFocus else programFocus;up=if(chatAvailable)chatEntryFocus else clockFocus},icon="spark",accent=accent,accentRing=true,enabled=!adOverlay&&!homeBackgroundAd&&notice==null&&(panel==null||panelPinned)){onInteraction()}
                if(cleanInteraction&&interactionBox&&!interaction) CompositionLocalProvider(LocalControlsEnabled provides (!adOverlay&&notice==null)){GlassButton(u,"",u.at(1737,934,76,76).focusRequester(sparkFocus).onPreviewKeyEvent{e->if(e.type==KeyEventType.KeyDown&&e.key==Key.DirectionDown){onPanel(null);true}else false},icon="spark",onClick={onPanel(null)})}
                if(!v21Podcast&&interaction && (panel==null||panelPinned)&&!homeBackgroundAd) CompositionLocalProvider(LocalControlsEnabled provides (!adOverlay&&notice==null)){InteractionCards(u, {onPanel(it)}, onInteraction,sparkFocus,screen==Screen.HOME,screen==Screen.AUDIO)}
                AnimatedVisibility(scheduleOverlay,enter=if(NexoTvParity.enabled)fadeIn(tween(250))+slideInVertically(tween(250)){it/30}else androidx.compose.animation.EnterTransition.None,exit=if(NexoTvParity.enabled)fadeOut(tween(250))+slideOutVertically(tween(250)){it/30}else androidx.compose.animation.ExitTransition.None){Box(Modifier.fillMaxSize()){Schedule(u,payload,program,accent,scheduleFocus,{onPanel(null)},account.str("id").ifBlank{guestName},scheduleGrid)}}
                 if(panel!=null&&panel!="schedule"&&panel!="chat") NativePanel(u,panel,payload,if(panel=="lyrics")displayTrack else track,history,historyLoading,historyError,forecast,lyrics,cep,api,station?.ownerId,accent,{onPanel(null)},onCepSaved,onOpen,services,account,onAccount,historyAd,panelAd,chatAds,pinned=panelPinned,onPin=onPin,panelBottom=if(screen==Screen.VIDEO&&trayOpen)760 else 850)
                Box(Modifier.fillMaxSize()){
                    Box(Modifier.fillMaxSize().zIndex(12f)){if(screen in listOf(Screen.AUDIO,Screen.VIDEO)&&chatAvailable&&!controls&&!cleanInteraction){Box(u.at(1740,950,30,30).focusRequester(passiveChatFocus).focusProperties{up=chatEntryFocus;down=chatEntryFocus;left=chatEntryFocus;right=chatEntryFocus}.focusable());LaunchedEffect(Unit){withFrameNanos{};if(!chatHasFocus)runCatching{passiveChatFocus.requestFocus()}}};CompositionLocalProvider(LocalControlsEnabled provides chatAvailable){NativeV22ChatPanel(u,station?.ownerId,services,chatAds,chatAvailable,panelPinned,onPin,{onPanel(null)},account.str("id"),onReleaseFocus={focusManager.clearFocus(force=true);runCatching{(if(screen in listOf(Screen.VIDEO,Screen.AUDIO)&&!controls)passiveChatFocus else if(screen==Screen.HOME)sparkFocus else focus).requestFocus()}},entryFocus=chatEntryFocus,bottomExit=if(cleanInteraction)sparkFocus else if(screen==Screen.VIDEO&&!controls)passiveChatFocus else if(screen==Screen.HOME||!v21Podcast)sparkFocus else focus,topExit=if(cleanInteraction)sparkFocus else if(screen==Screen.VIDEO&&!controls)passiveChatFocus else clockFocus,surfaceKey=screen.name,inputSerial=inputSerial,onChatFocus={chatHasFocus=it;onSmartChatFocus(it)},keepAlive=chatKeepAlive,ownAvatar=mainAvatar,onShowControls={onChatShowControls();focusManager.clearFocus(force=true);runCatching{(if(screen==Screen.HOME)sparkFocus else focus).requestFocus()}})}}
                }


            }
            if(screen==Screen.AUDIO||screen==Screen.VIDEO){
                val waitingNative=NexoV9PlayerWaiting(if(youtubeId==null)player else null)
                val waitingYoutube=screen==Screen.VIDEO&&youtubeId!=null&&youtubeRequested&&!playing&&playerError==null
                if(!cleanInteraction&&mosaicContent==null&&!(buffering&&(if(screen==Screen.AUDIO)controls&&audioFooterReady else chrome>.01f)&&(panelAllowsNavigation||interactionBox)))NexoV9StreamingIndicator(u,waitingNative||waitingYoutube,u.at(172,924,64,64).zIndex(8f))
            }
            NativeRewardOverlay(u,LocalNexoRewards.current,screen,accent)
            if(reminderText.isNotBlank()) Box(u.at(580,170,760,72).background(glass,u.round(24)).padding(u.space(15)),contentAlignment=Alignment.Center){Copy(reminderText,u,24,600)}
            if(notice==NEXO_V8_LOGIN||notice?.startsWith("Deseja sair do ")==true){
                val nexoV8Context=androidx.compose.ui.platform.LocalContext.current
                NexoV8Confirm(u,notice.orEmpty(),notice==NEXO_V8_LOGIN,{onNotice(null);if(notice==NEXO_V8_LOGIN)onPanel("pair")else onExitApp()},{onNotice(null)})
            }else if(notice!=null) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.60f)),contentAlignment=Alignment.Center) {
                val close=remember{FocusRequester()};LaunchedEffect(notice){close.requestFocus()}
                Column(Modifier.width(u.space(620)).background(glass,u.round(28)).padding(u.space(38)),verticalArrangement=Arrangement.spacedBy(u.space(28))) {
                    GlassButton(u,"",Modifier.align(Alignment.End).size(u.space(56)).focusRequester(close),icon="left"){onNotice(null)}
                    Copy(notice,u,28,500,lines=4)
                }
            }
        }
    }
}

@Composable internal fun Badge(u:TvUnits,label:String,accent:Color,compact:Boolean=false) {
    Box(Modifier.background(accentGlass(if(BuildConfig.STATION_SLUG=="interativafm"&&label in listOf("Áudio","Agora"))Color(0xFF242428)else accent),u.round(if(compact)10 else 13)).border(u.space(1),Color.White.copy(alpha=.25f),u.round(if(compact)10 else 13)).padding(horizontal=u.space(if(compact)13 else 15),vertical=u.space(if(compact)5 else 6))) { Copy(label,u,if(compact)15 else 21,650,color=if(label in listOf("Áudio","Agora"))Color.White else r28BadgeInk()) }
}
@Composable private fun Clock(u:TvUnits,modifier:Modifier,weather:JSONObject?,onPeek:(Boolean)->Unit,onClick:()->Unit,alert:String="",accent:Color=Color.Red) {
    var clock by remember { mutableStateOf(LocalTime.now(brasilia)) }
    LaunchedEffect(Unit){while(true){clock=LocalTime.now(brasilia);delay(15000)}}
    val temp=weather?.opt("temperature_2m") as? Number
    val weatherCode=(weather?.opt("weather_code") as? Number)?.toInt()
    var focused by remember { mutableStateOf(false) }
    val active=LocalControlsEnabled.current
    val clockInteraction=remember{MutableInteractionSource()}
    val hovered by clockInteraction.collectIsHoveredAsState()
    LaunchedEffect(active,focused,hovered){onPeek(active&&(focused||hovered))}
    val latestPeek by rememberUpdatedState(onPeek)
    DisposableEffect(Unit){onDispose{latestPeek(false)}}
    Row(modifier.r27FocusRing(u,focused&&active,circle=true).clip(CircleShape).hoverable(clockInteraction,enabled=active).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}.background(glass,CircleShape).border(u.space(1),Color.White.copy(alpha=.17f),CircleShape).clickable(enabled=active,onClick=onClick).semantics{contentDescription="Configurar previsão do tempo pelo CEP"},horizontalArrangement=Arrangement.Center,verticalAlignment=Alignment.CenterVertically){
        R25Digits(u,clock.format(DateTimeFormatter.ofPattern("HH:mm")),29,clock.toSecondOfDay().toLong(),clock=true)
        run {Spacer(Modifier.width(u.space(12)));Copy("|",u,22,400,color=Color.White.copy(alpha=.55f));Spacer(Modifier.width(u.space(12)));AnimatedVisibility(alert.isNotBlank(),enter=expandHorizontally()+fadeIn(),exit=shrinkHorizontally()+fadeOut()){Box(Modifier.padding(end=u.space(10)).background(accent,CircleShape).padding(horizontal=u.space(16),vertical=u.space(8))){Copy(alert,u,18,500,lines=1,color=r28BadgeInk())}};NativeWeatherIcon(weatherCode?:-1,Modifier.size(u.space(34)),isDay=weather?.optInt("is_day",1)!=0);Spacer(Modifier.width(u.space(8)));R25Digits(u,temp?.let{kotlin.math.round(it.toDouble()).toInt().toString()+"°"}?:"--°",28,temp?.let{kotlin.math.round(it.toDouble()).toLong()})}
    }
}
@OptIn(ExperimentalFoundationApi::class)
@Composable private fun Header(u:TvUnits,logo:String?,title:String,artist:String,cover:String,playing:Boolean,accent:Color,screen:Screen,weather:JSONObject?,trackFocus:Modifier,spectrum:PcmSpectrum,onToggle:()->Unit,onSearch:()->Unit,onCep:()->Unit,searchModifier:Modifier=Modifier,clockModifier:Modifier=Modifier,onClockPeek:(Boolean)->Unit={},lightweight:Boolean=false,positivaLoading:Boolean=false,weatherAlert18:String="") {
    if(lightweight){if(logo!=null)AsyncImage(logo,null,u.at(100,63,90,90),contentScale=ContentScale.Fit)}else Artwork(logo,u.at(100,63,90,90))
    var focused by remember { mutableStateOf(false) }
    val shape=u.round(16)
    val active=LocalControlsEnabled.current
    if(!lightweight||!NexoTvParity.enabled) Row(u.at(214,70,400,76).then(trackFocus).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}.r27FocusRing(u,focused&&active,16).background(glass,shape).border(u.space(1),Color.White.copy(alpha=.15f),shape).clickable(enabled=active,onClick=onToggle).padding(start=u.space(10),end=u.space(18),top=u.space(8),bottom=u.space(8)),verticalAlignment=Alignment.CenterVertically) {
        if(screen==Screen.HOME&&!lightweight)R25MiniMetadata(u,title,artist,safeImage(cover)?:logo,Modifier.weight(1f)) else {
        if(lightweight){val model=safeImage(cover)?:logo;Box(Modifier.size(u.space(60)).clip(u.round(8))){if(model!=null)AsyncImage(model,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)}}else if(!NexoTvParity.enabled&&(title.isBlank()||title=="Ao vivo"&&artist.isBlank())) NexoSkeleton(u,Modifier.size(u.space(60)),8) else if(NexoTvParity.enabled) Crossfade(targetState=safeImage(cover)?:logo,animationSpec=tween(220),label="positivaMiniCover"){model->Artwork(model,Modifier.size(u.space(60)).clip(u.round(8)),scale=ContentScale.Crop)} else NexoHomeImage(u,if(title.equals("INTERVALO",true))logo else safeImage(cover)?:logo,Modifier.size(u.space(60)),8,ContentScale.Crop)
        Spacer(Modifier.width(u.space(15)))
        if(lightweight){Column(Modifier.weight(1f).clipToBounds()){Copy(title.uppercase(),u,22,700,lines=1);Copy(artist,u,18,400,lines=1)}}else AnimatedContent(targetState=title to artist,modifier=Modifier.weight(1f).clipToBounds(),transitionSpec={(slideInVertically(tween(350,easing=FastOutSlowInEasing)){it/2}+fadeIn(tween(350))) togetherWith (slideOutVertically(tween(220)){ -it/2 }+fadeOut(tween(220)))},label="miniPlayerMetadata"){metadata->
            Column(Modifier.fillMaxWidth()){
                Copy(metadata.first.uppercase(),u,22,700,Modifier.basicMarquee(iterations=Int.MAX_VALUE,initialDelayMillis=2000,repeatDelayMillis=3000,velocity=24.dp))
                Copy(metadata.second,u,18,400,Modifier.basicMarquee(iterations=Int.MAX_VALUE,initialDelayMillis=2000,repeatDelayMillis=3000,velocity=24.dp))
            }
        }
        }
        Spacer(Modifier.width(u.space(10)))
        Box(Modifier.size(u.space(46)).clip(CircleShape).background(Color.Black.copy(alpha=.30f)),contentAlignment=Alignment.Center){
            if(positivaLoading)NexoScheduleSpinner(u,Modifier.size(u.space(30))) else Canvas(Modifier.size(u.space(30))){
                val w=size.width;val h=size.height;val sw=w*.085f
                if(playing){
                    drawLine(Color.White,Offset(w*.36f,h*.23f),Offset(w*.36f,h*.77f),sw,StrokeCap.Round)
                    drawLine(Color.White,Offset(w*.64f,h*.23f),Offset(w*.64f,h*.77f),sw,StrokeCap.Round)
                }else{
                    val triangle=Path().apply{moveTo(w*.34f,h*.20f);lineTo(w*.78f,h*.50f);lineTo(w*.34f,h*.80f);close()}
                    drawPath(triangle,Color.White,style=Stroke(sw,join=androidx.compose.ui.graphics.StrokeJoin.Round))
                }
            }
        }
    }
    val alert=if(screen==Screen.HOME&&!lightweight)weatherAlert18 else ""
    val alertWidth by animateFloatAsState(if(alert.isNotBlank()) 530f else 0f,tween(650,easing=FastOutSlowInEasing),label="weatherAlert16")
    GlassButton(u,"",u.at(1512f-alertWidth,76f,56f,56f).then(searchModifier),icon="search",onClick=onSearch)
    if(lightweight)V33VodClockBadge(u,u.at(1592,76,230,56),weather)else Clock(u,u.at(1592f-alertWidth,76f,230f+alertWidth,56f).then(clockModifier),weather,onClockPeek,onCep,alert,accent)
}
@Composable internal fun WatchHeader(u:TvUnits,logo:String?,name:String,screen:Screen,accent:Color,weather:JSONObject?,alpha:Float,enabled:Boolean,guestAvatar:Any,onProfile:()->Unit,onCep:()->Unit,clockModifier:Modifier=Modifier,onClockPeek:(Boolean)->Unit={},channelLabel:String="",offline:Boolean=false,weatherAlert18:String="") {
    val alertWidth by animateFloatAsState(if(weatherAlert18.isNotBlank())530f else 0f,tween(650,easing=FastOutSlowInEasing),label="r18WatchAlertWidth")
    Row(u.at(100,63,1000,90),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(25))) {
        Artwork(logo,Modifier.size(u.space(90),u.space(90)));Copy(name,u,22,500);NexoV8AnimatedBadge(u,channelLabel.ifBlank{if(screen==Screen.VIDEO)"Vídeo" else "Áudio"},accent)
    }
    if(offline||!NexoTvParity.enabled)Copy(if(offline)"• OFFLINE" else "• AO VIVO",u,20,600,u.at(1350f-alertWidth,91,135,44).alpha(alpha))else{
        val blink=rememberInfiniteTransition(label="liveDot")
        val pulse by blink.animateFloat(initialValue=.20f,targetValue=1f,animationSpec=infiniteRepeatable(tween(800),RepeatMode.Reverse),label="livePulse")
        Row(u.at(1350f-alertWidth,91,135,44).alpha(alpha),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(8))){Box(Modifier.size(u.space(10)).alpha(pulse).background(accent,CircleShape));Copy("AO VIVO",u,20,600)}
    }
    Clock(u,u.at(1485f-alertWidth,76,240f+alertWidth,62).alpha(alpha).then(clockModifier),weather,onClockPeek,onCep,weatherAlert18,accent)
    var avatarFocused by remember{mutableStateOf(false)}
    val avatarInteraction=remember{MutableInteractionSource()}
    val avatarHovered by avatarInteraction.collectIsHoveredAsState()
    val avatarEnabled=enabled&&LocalControlsEnabled.current
    Box(u.at(1751,67,80,80).alpha(alpha).onFocusChanged{avatarFocused=it.isFocused}.focusProperties{canFocus=avatarEnabled}.hoverable(avatarInteraction,enabled=avatarEnabled).r27FocusRing(u,avatarEnabled&&(avatarFocused||avatarHovered),circle=true).clickable(enabled=avatarEnabled,onClick=onProfile).semantics{contentDescription="Perfil"},contentAlignment=Alignment.Center){
        Box(Modifier.size(u.space(62)).clip(CircleShape).background(accentGlass(accent))){NativeAvatarImage(guestAvatar,Modifier.fillMaxSize())}
    }
}

internal fun nativeCurrentProgram(payload:JSONObject?,now:java.time.ZonedDateTime=java.time.ZonedDateTime.now(brasilia)):JSONObject? {
    val today=now.toLocalDate();val m=now.hour*60+now.minute
    return payload.rows("programas").filter{it.optBoolean("ativo",true)}.flatMap{segments(it,today)}.filter{m in it.start until it.end}.sortedWith(compareByDescending<Segment>{it.p.optBoolean("variavel")}.thenByDescending{it.start}).firstOrNull()?.p ?: payload?.optJSONObject("currentProgram")
}
private fun minute(s:String):Int? { val h=s.take(2).toIntOrNull()?:return null;val m=s.substringAfter(":").take(2).toIntOrNull()?:return null;return (h*60+m).takeIf{it in 0..1439} }
private fun labelMinute(m:Int)=String.format(Locale.ROOT,"%02d:%02d",m/60,m%60)
private val days=listOf("Segunda","Terça","Quarta","Quinta","Sexta","Sábado","Domingo")
private fun occurs(p:JSONObject,date:LocalDate):Boolean = if(p.optBoolean("variavel")) p.str("data_variavel").take(10)==date.toString() else p.strings("dias_semana").any{it.equals(days[date.dayOfWeek.value-1],true)}
private data class Segment(val p:JSONObject,val start:Int,val end:Int)
private fun segments(p:JSONObject,date:LocalDate):List<Segment>{
    val a=minute(p.str("horario_inicio"))?:return emptyList();val b=minute(p.str("horario_fim"))?:return emptyList()
    return buildList {
        if(occurs(p,date)) add(Segment(p,a,if(b<a)1440 else (b+1).coerceAtMost(1440)))
        if(b<a&&occurs(p,date.minusDays(1)))add(Segment(p,0,(b+1).coerceAtMost(1440)))
    }
}
@Composable private fun Schedule(u:TvUnits,payload:JSONObject?,current:JSONObject?,accent:Color,focus:FocusRequester,onBack:()->Unit,profile:String,prepared:List<List<Segment>>?) {
    val today=LocalDate.now(brasilia)
    val now by produceState(LocalTime.now(brasilia).let{it.hour*60+it.minute}){while(true){value=LocalTime.now(brasilia).let{it.hour*60+it.minute};delay(1000)}}
    val programs=payload.rows("programas")
    val liveFocus=remember{FocusRequester()}
    val context=androidx.compose.ui.platform.LocalContext.current
    val prefs=remember{context.getSharedPreferences("native_tv_settings",0)}
    val people=payload.rows("apresentadores").associateBy{it.str("id")}
    var details by remember{mutableStateOf<JSONObject?>(null)}
    val scroll=rememberScrollState()
    val positivaSchedule=NexoTvParity.enabled
    val timeFocus=remember{List(49){FocusRequester()}}
    val initial=u.space(((now/30)*56-230).coerceAtLeast(0))
    val density=androidx.compose.ui.platform.LocalDensity.current
    val halfHourPx=with(density){u.space(56).roundToPx()}.coerceAtLeast(1)
    val firstSlot by remember(scroll,halfHourPx){derivedStateOf{(scroll.value/halfHourPx-12).coerceAtLeast(0)}}
    val lastSlot=(firstSlot+25).coerceAtMost(47)
    var focusedSegment by remember{mutableStateOf("")}
    var restoreSegment by remember{mutableStateOf("")}
    val segmentFocus=remember{mutableMapOf<String,FocusRequester>()}
    var initialized by remember{mutableStateOf(false)}
    var savedScheduleScroll by remember{mutableIntStateOf(0)}
    fun closeDetails(){restoreSegment=focusedSegment;details=null}
    BackHandler(enabled=details!=null){closeDetails()}
    LaunchedEffect(details,restoreSegment){if(details==null&&restoreSegment.isNotBlank()){scroll.scrollTo(savedScheduleScroll);withFrameNanos{};runCatching{segmentFocus[restoreSegment]?.requestFocus()};withFrameNanos{};scroll.scrollTo(savedScheduleScroll);withFrameNanos{};scroll.scrollTo(savedScheduleScroll);restoreSegment=""}}
    LaunchedEffect(prepared!=null){if(prepared!=null&&!initialized){initialized=true;scroll.scrollTo(with(density){initial.roundToPx()});withFrameNanos{};runCatching{if(positivaSchedule)timeFocus[(now/30).coerceIn(0,47)].requestFocus()else liveFocus.requestFocus()}}else if(prepared==null){withFrameNanos{};runCatching{focus.requestFocus()}}}
    GlassButton(u,"",u.at(1768,148,52,52).focusRequester(focus),icon="left",onClick=onBack)
    Column(u.at(100,216,1720,654).background(Color(0xDF101113),u.round(30)).padding(u.space(14))) {
        Row(horizontalArrangement=Arrangement.spacedBy(u.space(12))) {
            Box(Modifier.width(u.space(120)).height(u.space(74)).background(Color(0xFF303136),u.round(23)),contentAlignment=Alignment.Center){Copy("Horário",u,20,600)}
            repeat(7){d-> val date=today.plusDays(d.toLong())
                Box(Modifier.weight(1f).height(u.space(74)).background(Color(0xFF303136),u.round(23)),contentAlignment=Alignment.Center){Copy((if(d==0)"hoje" else days[date.dayOfWeek.value-1].take(3).lowercase())+" "+date.format(DateTimeFormatter.ofPattern("dd/MM")),u,20,700)}
            }
        }
        Spacer(Modifier.height(u.space(8)))
        if(prepared==null) NexoScheduleLoading(u,Modifier.weight(1f).fillMaxWidth()) else if(programs.isEmpty()) Box(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){Copy("Nenhuma programação cadastrada.",u,28,500)} else Row(Modifier.weight(1f).verticalScroll(scroll),horizontalArrangement=Arrangement.spacedBy(u.space(12))) {
            Box(Modifier.width(u.space(120)).height(u.space(if(positivaSchedule)2744 else 2688)).background(Color(0xFF212224),u.round(18))) {
                for(n in if(positivaSchedule)0..48 else firstSlot..lastSlot){
                    var timeFocused by remember(n){mutableStateOf(false)}
                    val fm=if(positivaSchedule)Modifier.focusRequester(timeFocus[n]).focusProperties{canFocus=details==null;up=if(n>0)timeFocus[n-1]else FocusRequester.Cancel;down=if(n<48)timeFocus[n+1]else FocusRequester.Cancel;left=FocusRequester.Cancel}.onFocusChanged{timeFocused=it.isFocused}.r27FocusRing(u,timeFocused,12).focusable(enabled=details==null) else Modifier
                    Box(Modifier.offset(y=u.space(n*56)).height(u.space(56)).fillMaxWidth().then(fm),contentAlignment=Alignment.Center){Copy(if(n==48)"24:00" else labelMinute(n*30),u,18,700,color=if(n==now/30||timeFocused)Color.White else Color(0xFF8B8D94))}
                }
                if(positivaSchedule)Box(Modifier.offset(y=u.space(now*56f/30)).fillMaxWidth().height(u.space(2)).zIndex(10f).background(Color.White))
            }
            repeat(7){d->
                val date=today.plusDays(d.toLong())
                Box(Modifier.weight(1f).height(u.space(2688)).background(Color(0xFF171819),u.round(18))) {
                    prepared[d].filter{seg->seg.end>=firstSlot*30&&seg.start<=(lastSlot+1)*30||"$d:${seg.p.str("id")}:${seg.start}"==focusedSegment||d==0&&seg.p.str("id")==current.str("id")&&now in seg.start until seg.end}.forEach{seg->key(d,seg.p.str("id"),seg.start){
                        val segmentKey="$d:${seg.p.str("id")}:${seg.start}"
                        val cellFocus=remember(segmentKey){FocusRequester()}
                        DisposableEffect(segmentKey,cellFocus){segmentFocus[segmentKey]=cellFocus;onDispose{if(segmentFocus[segmentKey]===cellFocus)segmentFocus.remove(segmentKey)}}
                        val p=seg.p;val live=d==0&&p.str("id")==current.str("id")&&now in seg.start until seg.end
                        var focused by remember(p.str("id"),seg.start){mutableStateOf(false)}
                        val shape=u.round(20)
                        val height=((seg.end-seg.start)*56f/30-8).coerceAtLeast(35f)
                        Column(Modifier.offset(y=u.space(seg.start*56f/30)).height(u.space(height)).fillMaxWidth()
                            .then(if(live)Modifier.focusRequester(liveFocus)else Modifier).focusRequester(cellFocus).focusProperties{canFocus=details==null;if(positivaSchedule&&d==0)left=timeFocus[(now.coerceIn(seg.start,(seg.end-1).coerceAtLeast(seg.start))/30).coerceIn(0,47)]}.onFocusChanged{focused=it.isFocused;if(it.isFocused&&restoreSegment.isBlank())focusedSegment=segmentKey}
                            .background(if(live||focused)accentGlass(accent) else Brush.linearGradient(listOf(Color(0xFF303136),Color(0xFF202123))),shape)
                            .r27FocusRing(u,focused,20)
                            .clip(shape).clickable(enabled=details==null){savedScheduleScroll=scroll.value;focusedSegment=segmentKey;details=p}.padding(horizontal=u.space(15),vertical=u.space(10)),verticalArrangement=Arrangement.spacedBy(u.space(5))) {
                            Copy(p.str("nome"),u,19,700,lines=if(height>100)3 else 1)
                            if(seg.end-seg.start>90) {
                                val ids=p.strings("apresentadores_ids").ifEmpty{listOf(p.str("apresentador_id"))}
                                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(u.space(5))) {
                                    ids.take(2).forEach{id-> AsyncImage(coil.request.ImageRequest.Builder(context).data(safeImage(people[id].str("foto"))).size(112,112).build(),null,Modifier.size(u.space(56)).clip(CircleShape).background(accentGlass(accent)).alpha(if(live||focused)1f else .4f),contentScale=ContentScale.Crop,alignment=Alignment.TopCenter,colorFilter=if(live||focused)null else ColorFilter.colorMatrix(ColorMatrix().apply{setToSaturation(0f)}))}
                                }
                            }
                            Spacer(Modifier.weight(1f))
                            if(height>64)Copy((if(live)"no ar • " else "")+labelMinute(seg.start)+"–"+labelMinute(seg.end),u,16,500)
                        }
                    }}
                    if(d==0&&positivaSchedule) Box(Modifier.offset(y=u.space(now*56f/30)).fillMaxWidth().height(u.space(2)).zIndex(10f).background(Color.White))
                }
            }
        }
    }
    details?.let{p->
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.55f)),contentAlignment=Alignment.Center) {
            val back=remember{FocusRequester()};LaunchedEffect(p){withFrameNanos{};runCatching{back.requestFocus()}}
            val popupHeight=(420+((p.str("descricao").length-180).coerceIn(0,180)/3)).coerceAtMost(480)
            val popupMotion=remember(p.str("id")){Animatable(0f)}
            LaunchedEffect(p.str("id")){popupMotion.animateTo(1f,tween(280,easing=FastOutSlowInEasing))}
            Row(Modifier.size(u.space(1120),u.space(popupHeight)).graphicsLayer{alpha=popupMotion.value;scaleX=.97f+.03f*popupMotion.value;scaleY=scaleX}.clip(u.round(28)).background(Color(0xFF242529)).padding(start=u.space(24),end=u.space(28)),horizontalArrangement=Arrangement.spacedBy(u.space(25))) {
                val ids=p.strings("apresentadores_ids").ifEmpty{listOf(p.str("apresentador_id"))}
                var index by remember(p.str("id")){mutableIntStateOf(0)}
                LaunchedEffect(ids){if(ids.size>1)while(true){delay(4000);index=(index+1)%ids.size}}
                val readyPhoto=readyVisualUrl(people[ids.getOrNull(index)].str("foto"),400,480)
                Crossfade(readyPhoto,modifier=Modifier.width(u.space(325)).fillMaxHeight().padding(top=u.space(14)),animationSpec=tween(300),label="programPortrait"){image->PlainVisual(image,Modifier.fillMaxSize(),400,480,true)}
                Column(Modifier.weight(1f).padding(vertical=u.space(26)),verticalArrangement=Arrangement.spacedBy(u.space(10))) {
                    Copy(p.str("nome"),u,36,700,lines=2)
                    Copy(p.str("horario_inicio").take(5)+" – "+p.str("horario_fim").take(5),u,23)
                    val descriptionScroll=rememberScrollState()
                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(descriptionScroll)){
                        androidx.tv.material3.Text(p.str("descricao").ifBlank{"Descrição não cadastrada."},style=u.referenceText(22,400),color=Color.White)
                    }
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(u.space(18),Alignment.End),verticalAlignment=Alignment.CenterVertically){ReminderButton(u,prefs,profile,p);GlassButton(u,"",Modifier.size(u.space(56)).focusRequester(back),icon="left"){closeDetails()}}
                }
            }
        }
    }
}


/** Guest selection uses the Lote 16 two-row profile geometry. Identity remains session-local. */
@Composable private fun NativeProfiles(
    u:TvUnits,logo:String?,accent:Color,focus:FocusRequester,entryPending:Boolean,
    guestName:String,guestAvatar:Int,onContinue:()->Unit,onSave:(String,Int)->Unit,onConnect:()->Unit,account:JSONObject?,onLogout:()->Unit,leaving:Boolean=false
) {
    var editing by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf(guestName) }
    var avatar by remember { mutableIntStateOf(guestAvatar) }
    val editFocus=remember { FocusRequester() }
    var first by remember{mutableStateOf(false)};var second by remember{mutableStateOf(false)}
    LaunchedEffect(editing,leaving){if(leaving){first=false;delay(65);second=false}else if(!editing){first=false;second=false;withFrameNanos{};first=true;delay(65);second=true}else{first=false;second=false}}
    val firstMotion=animateFloatAsState(if(first)1f else 0f,tween(if(leaving)220 else 330),label="profileFirst")
    val secondMotion=animateFloatAsState(if(second)1f else 0f,tween(if(leaving)220 else 330),label="profileSecond")
    val avatarList=listOf(R.drawable.visitor_avatar,R.drawable.visitor_avatar_1,R.drawable.visitor_avatar_2,R.drawable.visitor_avatar_3,R.drawable.visitor_avatar_4,R.drawable.visitor_avatar_5,R.drawable.visitor_avatar_6,R.drawable.visitor_avatar_7,R.drawable.visitor_avatar_8)
    BackHandler(editing) { editing=false }
    LaunchedEffect(editing) { if(editing) editFocus.requestFocus() else runCatching { focus.requestFocus() } }
    Box(Modifier.fillMaxSize().background(Brush.linearGradient(if(NexoTvParity.enabled)
        if(!editing)listOf(Color.Black,Color.Black)else nexoStationPalette(accent) else
        listOf(accent,androidx.compose.ui.graphics.lerp(accent,Color.Black,.43f),Color(0xFF111114))))) {
        if(!editing&&NexoTvParity.enabled) R18ProfileBackdrop(accent)
        Artwork(logo?:if(BuildConfig.STATION_SLUG=="positivafm")R.drawable.splash_positiva else R.drawable.splash_interativa,u.at(100,64,100,90))
        if(!editing) {
            if(!first&&!leaving) NexoProfileRowSkeleton(u,280,false)
            if(!second&&!leaving) NexoProfileRowSkeleton(u,465,false,true)
            Copy(if(account==null)"Entre com sua conta Google para uma melhor experiência" else "Escolha seu perfil",u,30,300,u.at(220,94,1540,60))
            Row(u.at(180,280,1100,160).graphicsLayer{alpha=firstMotion.value;translationX=(1f-firstMotion.value)*-u.space(36).toPx()},verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(24))) {
                ProfileCircle(u,Modifier.focusRequester(focus),safeImage(account?.optJSONObject("user_metadata").str("avatar_url"))?:guestAvatar,"Continuar como $guestName",onContinue)
                Column(verticalArrangement=Arrangement.spacedBy(u.space(8))) {
                    Copy(guestName,u,29,600)
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(15))) {
                        Box(Modifier.background(Color.White.copy(alpha=.15f),CircleShape).padding(horizontal=u.space(14),vertical=u.space(5))) { Copy(if(account==null)"Visitante" else "Conta Google",u,18,400) }
                        if(account==null)GlassButton(u,"Editar",Modifier.height(u.space(47))) {name=guestName;avatar=guestAvatar;editing=true}
                    }
                    if(entryPending&&account==null) Copy("Entrar como visitante",u,20,400)
                }
            }
            Row(u.at(180,465,1200,160).graphicsLayer{alpha=secondMotion.value;translationX=(1f-secondMotion.value)*-u.space(36).toPx()},verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(24))) {
                if(account==null){ProfileCircle(u,Modifier,null,"Conectar minha conta Google",onConnect);Copy("Conectar minha conta",u,25,500)} else GlassButton(u,"Sair da conta Google",Modifier.height(u.space(62)),onClick=onLogout)
            }
        } else {
            Copy("Editar perfil",u,38,600,u.at(265,80,1100,64))
            Column(u.at(180,235,1000,700),verticalArrangement=Arrangement.spacedBy(u.space(24))) {
                Copy("Nome do perfil",u,25,500)
                BasicTextField(name,{name=it.take(60)},Modifier.focusRequester(editFocus).fillMaxWidth().background(Color.Black.copy(alpha=.55f),u.round(18)).padding(u.space(22)),
                    singleLine=true,textStyle=u.referenceText(28,400).copy(color=Color.White),cursorBrush=SolidColor(Color.White))
                Copy("Escolher avatar",u,25,500)
                LazyRow(horizontalArrangement=Arrangement.spacedBy(u.space(12)),contentPadding=PaddingValues(u.space(10))) {
                    items(avatarList) { item ->
                        ProfileCircle(u,Modifier,item,"Avatar "+(avatarList.indexOf(item)+1)){avatar=item}
                    }
                }
                Row(horizontalArrangement=Arrangement.spacedBy(u.space(18))) {
                    GlassButton(u,"Salvar",Modifier.height(u.space(64)),enabled=name.isNotBlank()){onSave(name.trim(),avatar);editing=false}
                    GlassButton(u,"Cancelar",Modifier.height(u.space(64))){editing=false}
                }
            }
            Artwork(avatar,u.at(1340,285,280,280).clip(CircleShape),scale=ContentScale.Crop)
        }
        Copy("V - "+BuildConfig.VERSION_NAME.substringBefore("-"),u,18,400,u.at(1200,1008,620,30),color=Color.White.copy(alpha=.6f),align=androidx.compose.ui.text.style.TextAlign.End)
    }
}

@Composable private fun ProfileCircle(u:TvUnits,modifier:Modifier,avatar:Any?,label:String,onClick:()->Unit) {
    var focused by remember { mutableStateOf(false) }
    val active=LocalControlsEnabled.current
    Box(modifier.size(u.space(164)).r27FocusRing(u,focused&&active,circle=true).clip(CircleShape).onFocusChanged { focused=it.isFocused }.focusProperties{canFocus=active}
        .clickable(enabled=active,onClick=onClick).semantics { contentDescription=label }.padding(u.space(7)),
        contentAlignment=Alignment.Center) {
        Box(Modifier.fillMaxSize().clip(CircleShape).background(glass),contentAlignment=Alignment.Center) {
            if(avatar!=null) Artwork(avatar,Modifier.fillMaxSize(),scale=ContentScale.Crop)
            else Copy("G",u,78,700)
        }
    }
}

@Composable private fun AnimatedPresenter(u:TvUnits,url:String,modifier:Modifier,bottomAligned:Boolean=false,homeMotion:Boolean=false){
    var visible by remember{mutableStateOf(false)}
    val readyPortrait=readyVisualUrl(url,768,972)
    LaunchedEffect(Unit){visible=true}
    Box(modifier){
        AnimatedVisibility(visible,enter=fadeIn(tween(650,delayMillis=if(homeMotion)200 else 0))+slideInHorizontally(tween(700,delayMillis=if(homeMotion)200 else 0,easing=FastOutSlowInEasing)){it/12},exit=fadeOut(tween(300))+slideOutHorizontally(tween(300)){it/12}){
            AnimatedContent(targetState=readyPortrait,transitionSpec={if(homeMotion){(fadeIn(tween(700,delayMillis=200))+slideInHorizontally(tween(700,delayMillis=200,easing=FastOutSlowInEasing)){it/12}) togetherWith (fadeOut(tween(300))+slideOutHorizontally(tween(300)){it/12})}else fadeIn(tween(500)) togetherWith fadeOut(tween(500))},label="presenterRotation"){image->PlainVisual(image,Modifier.fillMaxSize(),768,972,bottomAligned)}
        }
    }
}
@Composable private fun ExpandableProgram(u:TvUnits,modifier:Modifier,loading:Boolean=false,onClick:()->Unit){
    var focused by remember{mutableStateOf(false)}
    val active=LocalControlsEnabled.current
    Row(modifier.onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}.height(u.space(54)).r27FocusRing(u,focused&&active,circle=true).clip(CircleShape).border(u.space(1),Color.White.copy(alpha=.25f),CircleShape).clickable(enabled=active,onClick=onClick).semantics{contentDescription="Programação"}.padding(horizontal=u.space(13)),verticalAlignment=Alignment.CenterVertically){
        if(loading)NativeSpinner(u,Modifier.size(u.space(27)))else Symbol("plus",Modifier.size(u.space(27)))
        AnimatedVisibility(focused,enter=expandHorizontally(tween(260))+fadeIn(tween(220)),exit=shrinkHorizontally(tween(260))+fadeOut(tween(180))){Row{Spacer(Modifier.width(u.space(10)));Copy("programação",u,22,500)}}
    }
}
@Composable private fun ReminderButton(u:TvUnits,prefs:android.content.SharedPreferences,profile:String,p:JSONObject){
    val id=p.str("id")
    val key="reminders:"+profile
    var enabled by remember(key,id){mutableStateOf(prefs.getStringSet(key,emptySet()).orEmpty().contains(id))}
    GlassButton(u,if(enabled)"Lembrete ativado" else "Ativar lembrete · 5 min antes",Modifier.height(u.space(56))){
        val ids=prefs.getStringSet(key,emptySet()).orEmpty().toMutableSet()
        if(enabled)ids.remove(id)else ids.add(id)
        prefs.edit().putStringSet(key,ids).apply();enabled=!enabled
    }
}

@Composable internal fun NativeSpinner(u:TvUnits,modifier:Modifier){
    val transition=rememberInfiniteTransition(label="loading")
    val angle=transition.animateFloat(0f,360f,infiniteRepeatable(tween(850,easing=LinearEasing),repeatMode=RepeatMode.Restart),label="spin")
    Canvas(modifier){val sw=size.minDimension*.11f;drawArc(Color.White,angle.value,270f,false,topLeft=Offset(sw,sw),size=Size(size.width-2*sw,size.height-2*sw),style=Stroke(sw,cap=StrokeCap.Round))}
}
@Composable private fun VideoChannelCard(u:TvUnits,image:Any?,label:String,selected:Boolean,enabled:Boolean,modifier:Modifier=Modifier,onClick:()->Unit){
    var focused by remember{mutableStateOf(false)}
    val active=enabled&&LocalControlsEnabled.current
    val shape=u.round(18)
    val interactions=remember{MutableInteractionSource()};val hovered by interactions.collectIsHoveredAsState()
    Box(modifier.size(u.space(310),u.space(175)).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}.hoverable(interactions).r27FocusRing(u,active&&(focused||hovered),18).clip(shape).background(glass).clickable(enabled=active,onClick=onClick).semantics{contentDescription=label},contentAlignment=Alignment.Center){
        if(image!=null)Artwork(image,Modifier.fillMaxSize(),scale=ContentScale.Fit)else if(label=="Mosaico") NativeMosaicCardFace(u,focused||hovered)else Copy(label,u,24,600,align=TextAlign.Center)
        if(selected)Box(Modifier.align(Alignment.TopEnd).padding(u.space(24)).background(nexoStationAccent(),u.round(9)).padding(horizontal=u.space(10),vertical=u.space(4))){Copy("no ar",u,18,700,color=r28BadgeInk())}
    }
}

private data class HomeProgramSnapshot(val id:String,val name:String,val time:String,val presenter:String)
@Composable internal fun HomeProgramInfo(u:TvUnits,program:JSONObject?,presenter:JSONObject?,stationName:String,accent:Color){
    val start=program.str("horario_inicio").take(5)
    val end=program.str("horario_fim").take(5)
    val snapshot=HomeProgramSnapshot(program.str("id"),program.str("nome").ifBlank{stationName},if(start.isNotBlank()&&end.isNotBlank())"$start – $end" else "",presenter.str("nome"))
    var entered by remember{mutableStateOf(false)}
    LaunchedEffect(Unit){entered=true}
    AnimatedVisibility(entered,enter=fadeIn(tween(700))+slideInHorizontally(tween(700,easing=FastOutSlowInEasing)){-it/8},exit=fadeOut(tween(300))+slideOutHorizontally(tween(300)){-it/8}){
        Column(verticalArrangement=Arrangement.spacedBy(u.space(9))){
            Badge(u,"NO AR",accent,compact=true)
            Copy(snapshot.name,u,35,700,lines=2)
            if(snapshot.time.isNotBlank())Copy(snapshot.time,u,22,500)
            if(snapshot.presenter.isNotBlank())Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(10))){Symbol("mic",Modifier.size(u.space(24)));NexoPresenterName15(u,snapshot.presenter,24)}
        }
    }
}

@Composable private fun HomeBackgroundCountdown(u:TvUnits,endsAt:Long,modifier:Modifier){
    val fraction=remember(endsAt){Animatable(homeBackgroundAdProgress(endsAt,android.os.SystemClock.elapsedRealtime()))}
    LaunchedEffect(endsAt){val remaining=(endsAt-android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0L);fraction.snapTo(homeBackgroundAdProgress(endsAt,android.os.SystemClock.elapsedRealtime()));fraction.animateTo(1f,tween(remaining.toInt(),easing=LinearEasing))}
    Box(modifier.clip(CircleShape).background(Color.Black.copy(alpha=.48f)).semantics{contentDescription="Tempo de exibição da publicidade"},contentAlignment=Alignment.Center){
        Canvas(Modifier.size(u.space(48))){val sw=u.space(4).toPx();val top=Offset(sw,sw);val arc=Size(size.width-2*sw,size.height-2*sw);drawArc(Color.White.copy(alpha=.28f),-90f,360f,false,top,arc,style=Stroke(sw));drawArc(Color.White,-90f,360f*fraction.value,false,top,arc,style=Stroke(sw,cap=StrokeCap.Round))}
    }
}

@Composable private fun loteAudioMotion(u:TvUnits,delayMs:Int,leaving:Boolean,direction:Int):Modifier {
    val motion=remember{Animatable(0f)}
    LaunchedEffect(leaving){motion.animateTo(if(leaving)0f else 1f,tween(if(leaving)200 else 750,delayMillis=if(leaving)0 else delayMs,easing=FastOutSlowInEasing))}
    return Modifier.graphicsLayer{alpha=motion.value;translationX=direction*(1f-motion.value)*u.space(64).toPx()}
}

// NEXO_PROFILE_SKELETON_V2

// NEXO_PERFIS_TRANSICAO_P1

private fun nexoIsInterval(track:JSONObject?):Boolean = isNativeBreak(track)||listOf(track.str("titulo"),track.str("artista")).any{it.trim().equals("intervalo",true)||it.trim().equals("intervalo comercial",true)}

// NEXO_HOME_P2_V1

// NEXO_SMART_BACKGROUND_V34: backend-approved references, no provider API calls.
internal data class NexoBackgroundImage(val url:String,val credit:String,val verifiedArtistPortrait:Boolean=false){fun candidateKey()=url.substringBefore("?")+":"+verifiedArtistPortrait}
internal data class NexoBackgroundSpec(val key:String,val title:String,val images:List<NexoBackgroundImage>,val palette:List<String>)
internal fun nexoBackgroundKey(artist:String)=R24Rules.artistKey(artist)
internal fun nexoReadBackground(data:JSONObject?):NexoBackgroundSpec? {
    val raw=data?.optJSONObject("smartBackground")?:return null
    if(raw.optInt("version",0)!=1)return null
    if(raw.str("status") !in setOf("ready","no_image"))return null
    val key=nexoBackgroundKey(raw.str("artist"));if(key.isBlank())return null
    // Reject a response not tied to the artist of its music snapshot.
    val music=data.optJSONObject("musicData")
    val sourceArtist=music.str("artista").ifBlank{data.str("artista")}
    if(nexoBackgroundKey(sourceArtist)!=key)return null
    val title=music.str("titulo").ifBlank{data.str("musica")}
    val images=if(raw.str("status")=="no_image")emptyList() else raw.rows("images").mapNotNull{item->
        val source=item.str("source").lowercase(java.util.Locale.ROOT)
        val url=item.str("url");val credit=item.str("credit").trim()
        if(!item.optBoolean("approved",false)||source !in setOf("fanart.tv","wikimedia","deezer")||!url.startsWith("https://")||item.str("license").isBlank()||(item.optBoolean("requiresAttribution",false)&&credit.isBlank()))null
        else NexoBackgroundImage(url,credit)
    }.distinctBy{it.url}.take(5)
    val palette=raw.strings("palette").filter{it.matches(Regex("#[0-9a-fA-F]{6}"))}.take(3)
    return NexoBackgroundSpec(key,title,images,palette)
}
private fun nexoChooseBackground(pool:List<NexoBackgroundImage>,last:String):NexoBackgroundImage? =
    (pool.filter{it.url!=last}.ifEmpty{pool}).let{available->if(last.isBlank())available.firstOrNull{!it.verifiedArtistPortrait}?:available.firstOrNull() else available.randomOrNull()}
private data class NexoBackgroundFrame(val photo:NexoBackgroundImage?,val visible:Boolean,val bitmap:android.graphics.Bitmap?=null)
@Composable private fun nexoBackgroundFrame(key:String,artist:String,pool:List<NexoBackgroundImage>,excluded:Set<String>,enabled:Boolean):NexoBackgroundFrame {
    val context=androidx.compose.ui.platform.LocalContext.current
    var frame by remember(key){mutableStateOf(NexoBackgroundFrame(null,false))}
    LaunchedEffect(key,artist,pool,excluded,enabled){
        if(!enabled){frame=frame.copy(visible=false);return@LaunchedEffect}
        android.util.Log.i("NexoBackground","live artist="+R24Rules.artistKey(artist)+" approved="+pool.size)
        val remaining=R24SmartBackground.candidates(artist,pool,excluded).toMutableList();var last=""
        val tried=remaining.map{it.candidateKey()}.toMutableSet()
        var alternativeStage=0
        suspend fun loadAlternatives(){
            val found=when(alternativeStage++){
                0->R24SmartBackground.discover(artist,excluded)
                1->R24SmartBackground.discoverAll(artist,excluded)
                else->emptyList()
            }
            for(photo in found)if(tried.add(photo.candidateKey()))remaining.add(photo)
        }
        suspend fun prepared():Pair<NexoBackgroundImage,android.graphics.Bitmap>? {
            while(true){
                while(remaining.isEmpty()&&alternativeStage<2)loadAlternatives()
                val next=nexoChooseBackground(remaining,last)?:return null
                val decoded=R24SmartBackground.decode(context,artist,next,false)
                if(decoded!=null)return next to decoded.bitmap
                remaining.remove(next)
            }
        }
        var candidate=prepared()
        // No-image is not a permanent state; retry discovery with a bounded cadence.
        while(candidate==null){
            frame=frame.copy(visible=false);delay(60_000L);alternativeStage=0;tried.clear()
            remaining.addAll(R24SmartBackground.candidates(artist,pool,excluded));tried.addAll(remaining.map{it.candidateKey()})
            candidate=prepared()
        }
        var next=candidate ?: return@LaunchedEffect
        while(true){
            frame=NexoBackgroundFrame(next.first,true,next.second);last=next.first.url
            if(remaining.size<=1&&alternativeStage>=2)return@LaunchedEffect
            delay(20_000L)
            // Keep the current image visible during optional discovery.
            while(remaining.size<=1&&alternativeStage<2)loadAlternatives()
            if(remaining.size<=1)return@LaunchedEffect
            frame=frame.copy(visible=false)
            val gradientStart=android.os.SystemClock.elapsedRealtime()
            // Warm only the next image during the gradient; avoid five simultaneous decodes.
            val upcoming=kotlinx.coroutines.withTimeoutOrNull(8_000L){prepared()}
            delay((10_000L-(android.os.SystemClock.elapsedRealtime()-gradientStart)).coerceAtLeast(0L))
            if(upcoming==null){frame=NexoBackgroundFrame(next.first,true,next.second);return@LaunchedEffect}
            next=upcoming
        }
    }
    return frame
}
@Composable private fun nexoCoverGradient(cover:String,palette:List<String>,enabled:Boolean):List<Color> {
    val context=androidx.compose.ui.platform.LocalContext.current
    val supplied=remember(palette){palette.mapNotNull{runCatching{Color(android.graphics.Color.parseColor(it))}.getOrNull()}}
    var sampled by remember(cover){mutableStateOf<List<Color>>(emptyList())}
    LaunchedEffect(cover,enabled,supplied){
        if(!enabled||supplied.isNotEmpty()||safeImage(cover)==null)return@LaunchedEffect
        try{
            val result=coil.Coil.imageLoader(context).execute(coil.request.ImageRequest.Builder(context).data(cover).size(24,24).allowHardware(false).build())
            val bitmap=((result as? coil.request.SuccessResult)?.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap?:return@LaunchedEffect
            // Sample at most 25 pixels from the small cover, not the background photo.
            val colors=withContext(Dispatchers.Default){
                val pixels=(0..4).flatMap{y->(0..4).map{x->bitmap.getPixel((bitmap.width-1)*x/4,(bitmap.height-1)*y/4)}}
                val useful=pixels.filter{android.graphics.Color.alpha(it)>128&&maxOf(android.graphics.Color.red(it),android.graphics.Color.green(it),android.graphics.Color.blue(it))>35}
                val chosen=useful.ifEmpty{pixels};val r=chosen.map{android.graphics.Color.red(it)}.average().toFloat()/255f
                val g=chosen.map{android.graphics.Color.green(it)}.average().toFloat()/255f;val b=chosen.map{android.graphics.Color.blue(it)}.average().toFloat()/255f
                listOf(Color(r*.72f,g*.72f,b*.72f),Color(r*.30f,g*.30f,b*.30f),Color(0xFF111114))
            };sampled=colors
        }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){}
    }
    return if(supplied.isNotEmpty())listOf(supplied.first(),supplied.getOrElse(1){supplied.first().copy(alpha=.7f)},Color(0xFF111114)) else sampled
}

@Composable private fun nexoResolvedImage(title:String,artist:String,candidate:String,enabled:Boolean,excluded:Set<String>,artistPhoto:Boolean):String {
    val context=androidx.compose.ui.platform.LocalContext.current
    var resolved by remember(title,artist,candidate,enabled,excluded,artistPhoto){mutableStateOf("")}
    LaunchedEffect(title,artist,candidate,enabled,excluded,artistPhoto){
        if(!enabled)return@LaunchedEffect
        suspend fun usable(url:String):Boolean {
            val valid=safeImage(url)?:return false
            if(valid.substringBefore("?") in excluded)return false
            return try{coil.Coil.imageLoader(context).execute(coil.request.ImageRequest.Builder(context).data(valid).size(if(artistPhoto)1280 else 440).build()) is coil.request.SuccessResult}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){false}
        }
        if(usable(candidate)){resolved=candidate;return@LaunchedEffect}
        val fallback=if(artistPhoto&&NexoTvParity.enabled){
            val variants=listOf(artist,artist.replace(Regex("(?i) +e +")," & "),artist.replace("&"," e ").replace(Regex(" +")," ").trim()).distinct()
            var found=""
            for(name in variants){val image=nexoFindArtistPhoto(name);if(usable(image)){found=image;break}}
            found
        }else if(artistPhoto)nexoFindArtistPhoto(artist) else nexoFindCurrentCover(title,artist)
        if(usable(fallback))resolved=fallback else if(!artistPhoto){repeat(2){delay(1800L);if(usable(candidate)){resolved=candidate;return@LaunchedEffect};val retry=nexoFindCurrentCover(title,artist);if(usable(retry)){resolved=retry;return@LaunchedEffect}}}
    }
    return resolved
}

// NEXO_SPLASH_HOME_V1

// NEXO_HOME_SCHEDULE_V2

// NEXO_COMPACT_V2

// NEXO_NAV_COMPACT_V4

// NEXO_V5_VISUAL


@Composable internal fun NexoV7ChannelButton(u:TvUnits,role:String,modifier:Modifier=Modifier,icon:String?,enabled:Boolean=true,loading:Boolean=false,accent:Color?=null,outline:Boolean=false,accentRing:Boolean=false,iconAfter:Boolean=false,onClick:()->Unit){
    val bounds=when(role){
        "back"->u.at(124,936,40,40)
        "play"->u.at(172,924,64,64)
        "up"->u.at(184,870,40,40)
        "down"->u.at(184,1000,40,40)
        "schedule"->u.at(1457,940,260,64)
        else->u.at(1737,934,76,76)
    }
    GlassButton(u,if(role=="schedule")"programação" else "",bounds.then(modifier),icon=icon,enabled=enabled,loading=loading,accent=accent,outline=outline,accentRing=accentRing,iconAfter=iconAfter,onClick=onClick)
}
internal fun TvUnits.nexoV7AgoraAt()=at(280,914,900,85)

// NEXO_V7_FOUR

// NEXO_V8_GUEST_CHANNELS

// NEXO_V9_STABILITY

// NEXO_LOCAL_V10_20261202

// NEXO_LOCAL_V11_20261202

// NEXO_LOCAL_V12_20261202

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V14_20261202

// Pause Ads uses the campaign creative, not the yellow mockup.
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable internal fun NativePauseAds(visible:Boolean,image:String?,program:JSONObject?,presenter:JSONObject?,payload:JSONObject?,pausedEpisode:JSONObject?=null,pausedListener:String="",onResume:()->Unit){
    val resume by rememberUpdatedState(onResume)
    val focus=remember{FocusRequester()}
    var retainedImage by remember{mutableStateOf<String?>(null)}
    LaunchedEffect(image){if(image!=null)retainedImage=image}
    val creative=image?:retainedImage
    BackHandler(enabled=visible){resume()}
    AnimatedVisibility(visible=visible&&creative!=null,modifier=Modifier.fillMaxSize().zIndex(30f),enter=fadeIn(tween(450)),exit=fadeOut(tween(250))){
        TvViewport(Modifier.background(Color.Black)){u->
            val colors=payload?.optJSONObject("playerColors")
            val raw=colors.str("dominantColor").ifBlank{colors.str("homeAccent")}.ifBlank{colors.str("primary")}.ifBlank{colors.str("accent")}
            val accent=runCatching{Color(android.graphics.Color.parseColor(raw))}.getOrElse{nexoStationAccent()}
            Box(Modifier.fillMaxSize().background(Color.Black)){
                NativePauseCreative(creative.orEmpty(),visible)
                val cardMotion=remember{Animatable(0f)}
                LaunchedEffect(visible){if(visible){cardMotion.snapTo(0f);cardMotion.animateTo(1f,tween(1250,easing=FastOutSlowInEasing))}else cardMotion.animateTo(0f,tween(240))}
                Box(u.at(94,190,455,700).graphicsLayer{alpha=cardMotion.value;translationX=(cardMotion.value-1f)*u.space(490).toPx()}.clip(u.round(40)).background(Brush.linearGradient(listOf(Color.Black,androidx.compose.ui.graphics.lerp(Color.Black,accent,.38f),accent)))){
                    if(pausedEpisode!=null){Column(Modifier.fillMaxSize().padding(u.space(35)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(16))){Copy("SEU",u,26,500);Copy("TOP 10",u,65,800);Copy(pausedListener,u,24,600,lines=2,align=TextAlign.Center);Spacer(Modifier.weight(1f));Artwork(safeImage(pausedEpisode.str("capa").ifBlank{pausedEpisode.str("thumbnail")}),Modifier.size(u.space(220)).clip(u.round(16)),scale=ContentScale.Crop);Copy(pausedEpisode.str("title").ifBlank{pausedEpisode.str("titulo")},u,28,700,lines=3,align=TextAlign.Center);Copy(pausedEpisode.str("artista").ifBlank{pausedEpisode.str("artist")},u,22,400,lines=2,align=TextAlign.Center)}}else{
                    AsyncImage(safeImage(presenter.str("foto")),null,Modifier.fillMaxSize().padding(top=u.space(75)),contentScale=ContentScale.Fit,alignment=Alignment.BottomCenter)
                    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent,Color.Transparent,Color.Black.copy(alpha=.16f)))))
                    Copy("AGORA NO AR",u,22,600,Modifier.align(Alignment.TopStart).padding(start=u.space(44),top=u.space(34)))
                    val seal=safeImage(program.str("selo"))
                    if(seal!=null)AsyncImage(seal,"Selo do programa no ar",Modifier.align(Alignment.BottomCenter).padding(bottom=u.space(56)).size(u.space(380),u.space(235)),contentScale=ContentScale.Fit)
                    else Copy(program.str("nome"),u,31,700,Modifier.align(Alignment.BottomCenter).padding(horizontal=u.space(24),vertical=u.space(70)),lines=3,align=TextAlign.Center)
                    }
                }
                CompositionLocalProvider(LocalControlsEnabled provides visible){
                    GlassButton(u,"",u.at(1754,90,48,48).focusRequester(focus).focusProperties{up=FocusRequester.Cancel;down=FocusRequester.Cancel;left=FocusRequester.Cancel;right=FocusRequester.Cancel},icon="left",enabled=visible,onClick={resume()})
                }
                LaunchedEffect(visible){if(visible){withFrameNanos{};runCatching{focus.requestFocus()}}}
            }
        }
    }
}

// NEXO_LOCAL_V15_20261202


@Composable internal fun NativeMosaicCardFace(u:TvUnits,focused:Boolean){
    val scale by animateFloatAsState(if(focused)1.055f else 1f,tween(260,easing=FastOutSlowInEasing),label="mosaicFaceScale")
    Column(Modifier.fillMaxSize().background(Color(0xC8262629)).graphicsLayer{scaleX=scale;scaleY=scale},horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
        Canvas(Modifier.size(u.space(76),u.space(54))){
            val g=size.width*.10f;val w=(size.width-g)/2;val h=(size.height-g)/2
            val stroke=Stroke(u.space(2.4f).toPx())
            drawRoundRect(Color.White,Offset(0f,0f),Size(w,size.height),CornerRadius(u.space(5).toPx()),style=stroke)
            drawRoundRect(Color.White,Offset(w+g,0f),Size(w,h),CornerRadius(u.space(5).toPx()),style=stroke)
            drawRoundRect(Color.White,Offset(w+g,h+g),Size(w,h),CornerRadius(u.space(5).toPx()),style=stroke)
        }
        Spacer(Modifier.height(u.space(10)));Copy("Mosaico",u,25,500)
    }
}

internal fun nativePauseIsVideo(url:String):Boolean=url.substringBefore('?').substringBefore('#').lowercase().let{it.endsWith(".mp4")||it.endsWith(".webm")||it.endsWith(".m3u8")||it.endsWith(".mov")||it.endsWith(".m4v")}
@Composable private fun NativePauseCreative(url:String,visible:Boolean){
    val reportStaticAd=LocalNativeAdMetric.current
    val isVideo=remember(url){nativePauseIsVideo(url)}
    if(isVideo&&visible){
        val context=androidx.compose.ui.platform.LocalContext.current
        val player=remember(url){ExoPlayer.Builder(context,LevelingRenderers(context)).setLoadControl(nativeLoadControl(context,true)).build().apply{
            volume=0f;repeatMode=androidx.media3.common.Player.REPEAT_MODE_ONE
            setMediaItem(androidx.media3.common.MediaItem.fromUri(url));prepare();playWhenReady=true
        }}
        DisposableEffect(player){
            val listener=object:androidx.media3.common.Player.Listener{
                override fun onRenderedFirstFrame(){reportStaticAd("pause_ads",url,"impression")}
            }
            player.addListener(listener)
            onDispose{player.removeListener(listener);player.release()}
        }
        AndroidView(factory={ctx->(android.view.LayoutInflater.from(ctx).inflate(R.layout.smart_break_player,null) as PlayerView).apply{useController=false;this.player=player;isFocusable=false;isFocusableInTouchMode=false;descendantFocusability=android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS}},modifier=Modifier.fillMaxSize(),onRelease={it.player=null},update={it.player=player})
    }else if(!isVideo){
        val zoom=remember{Animatable(1f)}
        LaunchedEffect(url,visible){if(visible){zoom.snapTo(1f);while(true){zoom.animateTo(1.05f,tween(10000,easing=FastOutSlowInEasing));zoom.animateTo(1f,tween(10000,easing=FastOutSlowInEasing))}}}
        AsyncImage(url,"Publicidade em pausa",Modifier.fillMaxSize().graphicsLayer{scaleX=zoom.value;scaleY=zoom.value},contentScale=ContentScale.Crop,onSuccess={if(visible)reportStaticAd("pause_ads",url,"impression")})
    }
}

// NEXO_LOCAL_V16_20261202

// NEXO_LOCAL_V16_INTERATIVA_20261202

// NEXO_LOCAL_V17_20261202

// NEXO_CATALOG_V18 — public catalog rows; no invented media URLs.
internal data class NexoCatalogGroup(val name:String,val rows:List<JSONObject>,val top:Boolean=false)
internal fun nexoCatalogGroups(data:JSONObject?):List<NexoCatalogGroup> = listOf(NexoCatalogGroup("Seu Top10",emptyList(),true)) + data.rows("channels").filter{it.str("type")=="catalog"}.groupBy{it.str("catalog_name").ifBlank{it.str("name").ifBlank{"Catálogo"}}}.map{NexoCatalogGroup(it.key,it.value)}
private fun nexoPositivaCategory(data:JSONObject?,g:NexoCatalogGroup):String {
    if(g.top)return "Musical"
    fun norm(value:String)=java.text.Normalizer.normalize(value,java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase().trim()
    val name=norm(g.name)
    val program=data.rows("programas").firstOrNull{norm(it.str("nome"))==name}?:data.rows("programas").firstOrNull{val n=norm(it.str("nome"));n.isNotBlank()&&(name.startsWith(n+" ")||n.startsWith(name+" "))}
    return program.str("tipo_programa").ifBlank{g.rows.firstOrNull().str("tipo_programa")}.ifBlank{g.rows.firstOrNull().str("categoria")}.ifBlank{if(BuildConfig.STATION_SLUG=="positivafm"&&name.contains("primeira hora"))"Jornalístico" else ""}.replaceFirstChar{it.uppercase()}
}
private fun Modifier.positivaFadeEdge()=graphicsLayer{compositingStrategy=androidx.compose.ui.graphics.CompositingStrategy.Offscreen}.drawWithContent{drawContent();drawRect(Brush.horizontalGradient(0f to Color.Black,.94f to Color.Black,1f to Color.Transparent),blendMode=androidx.compose.ui.graphics.BlendMode.DstIn)}
@Composable private fun NexoPositivaCategoryBadge(u:TvUnits,category:String,modifier:Modifier){if(category.isNotBlank())Box(modifier.border(u.space(1),Color.White,CircleShape).padding(horizontal=u.space(14),vertical=u.space(4))){Copy(category,u,16,400)}}
@Composable internal fun NexoPositivaTopSeal(u:TvUnits,accent:Color,modifier:Modifier=Modifier,compact:Boolean=false){
    Column(modifier,horizontalAlignment=Alignment.Start){
        Copy("S E U",u,if(compact)16 else 23,500,Modifier.padding(start=u.space(4)))
        Row(verticalAlignment=Alignment.CenterVertically){Copy("TOP",u,if(compact)35 else 76,900);Copy("10",u,if(compact)39 else 84,900,color=accent)}
    }
}
internal fun nexoCatalogPlaylist(url:String):String? {
    // Query parameter names may be uppercased by the editor. The ID itself is case-sensitive.
    val value=Regex("(?:[?&])list=([^&#]+)",RegexOption.IGNORE_CASE).find(url.trim().replace("&amp;","&",ignoreCase=true))?.groupValues?.get(1) ?: return null
    return android.net.Uri.decode(value).takeIf{it.matches(Regex("[A-Za-z0-9_-]{8,120}"))}
}
// House Mix mapping: background_url = catalog logo; logo_url = horizontal thumb.
private fun nexoV19CatalogLogo(row:JSONObject?):String? = safeImage(row.str("background_url")).takeUnless{it==safeImage(row.str("cover_url"))||it==safeImage(row.str("logo_url"))}

private suspend fun nexoV19Playlist(services:NativeServices,id:String):List<JSONObject> {
    // Existing House Mix function remains the preferred source.
    try {
        val videos=services.v33YoutubePlaylist(id)
        if(videos.isNotEmpty())return videos
    }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoCatalog","House Mix playlist: "+e.message)}
    // Public YouTube RSS fallback: no credentials sent outside House Mix.
    return withContext(Dispatchers.IO){
        val uri=android.net.Uri.parse("https://www.youtube.com/feeds/videos.xml").buildUpon().appendQueryParameter("playlist_id",id).build()
        val c=java.net.URL(uri.toString()).openConnection() as java.net.HttpURLConnection
        try {
            c.connectTimeout=8000;c.readTimeout=10000;c.instanceFollowRedirects=false
            c.setRequestProperty("Accept","application/atom+xml, application/xml, text/xml")
            c.setRequestProperty("User-Agent","Mozilla/5.0")
            val code=c.responseCode
            check(code in 200..299){"YouTube playlist HTTP $code"}
            val items=mutableListOf<JSONObject>()
            c.inputStream.use{stream->
                val parser=android.util.Xml.newPullParser()
                parser.setFeature(org.xmlpull.v1.XmlPullParser.FEATURE_PROCESS_NAMESPACES,true)
                parser.setInput(stream,"UTF-8")
                var entry:JSONObject?=null
                var event=parser.eventType
                while(event!=org.xmlpull.v1.XmlPullParser.END_DOCUMENT){
                    if(event==org.xmlpull.v1.XmlPullParser.START_TAG){
                        when(parser.name){
                            "entry"->entry=JSONObject()
                            "videoId"->entry?.let{it.put("videoId",parser.nextText())}
                            "title"->if(parser.namespace=="http://www.w3.org/2005/Atom")entry?.let{it.put("title",parser.nextText())}
                            "published"->entry?.let{it.put("published",parser.nextText())}
                        }
                    }else if(event==org.xmlpull.v1.XmlPullParser.END_TAG&&parser.name=="entry"){
                        entry?.let{row->val video=row.str("videoId");if(video.matches(Regex("[A-Za-z0-9_-]{11}")))items.add(row.put("thumbnail","https://i.ytimg.com/vi/$video/mqdefault.jpg"))}
                        entry=null
                    }
                    event=parser.next()
                }
            }
            items
        }finally{c.disconnect()}
    }
}

@Composable private fun NexoV18Card(u:TvUnits,modifier:Modifier,selected:Boolean=false,enabled:Boolean=true,coverCard:Boolean=false,cardAccent:Color?=null,episodeTint:Boolean=false,onClick:()->Unit,content:@Composable BoxScope.()->Unit){
    var focused by remember{mutableStateOf(false)}
    val interaction=remember{androidx.compose.foundation.interaction.MutableInteractionSource()}
    val hovered by interaction.collectIsHoveredAsState()
    val highlighted=focused||(NexoTvParity.enabled&&coverCard&&hovered)
    val scale by animateFloatAsState(if(highlighted&&enabled)if(coverCard)1.14f else 1.035f else 1f,tween(200),label="catalogFocus")
    Box(modifier.zIndex(if(highlighted&&enabled)1f else 0f).onFocusChanged{focused=it.isFocused}.hoverable(interaction,enabled=enabled).focusProperties{canFocus=enabled}.graphicsLayer{scaleX=scale;scaleY=scale;alpha=if(coverCard&&!highlighted).85f else 1f}.padding(u.space(if(coverCard)12 else 6)).r27FocusRing(u,highlighted&&enabled,if(coverCard)30 else 13,visualScale=scale).clip(u.round(if(coverCard)30 else 13)).then(if(cardAccent!=null)Modifier.background(Brush.linearGradient(listOf(cardAccent.copy(alpha=if(episodeTint).2f else .65f),androidx.compose.ui.graphics.lerp(cardAccent,Color.Black,.55f).copy(alpha=if(episodeTint).2f else .78f))))else Modifier.background(Color(0xFF242529))).clickable(interactionSource=interaction,indication=null,enabled=enabled,onClick=onClick),content=content)
}

@Composable internal fun NexoV18Catalog(u:TvUnits,data:JSONObject?,api:HouseMixClient,services:NativeServices,owner:String?,account:JSONObject?,profile:String,accent:Color,active:Boolean,onBack:()->Unit,onEpisode:(JSONObject)->Unit,playingEpisode:Boolean=false,entryFocus:FocusRequester=FocusRequester.Default,approvedBackgrounds:Map<String,NexoBackgroundSpec> = emptyMap()){
    val groups=remember(data){nexoCatalogGroups(data)}
    var picked by remember{mutableStateOf<String?>(null)}
    var lastGroup by remember{mutableStateOf("Seu Top10")}
    var lastEpisode by remember{mutableStateOf("")}
    var positivaOpening by remember{mutableStateOf<JSONObject?>(null)}
    val positivaPageAlpha by animateFloatAsState(if(positivaOpening==null)1f else 0f,tween(280),label="positivaCatalogPage")
    LaunchedEffect(positivaOpening){val next=positivaOpening?:return@LaunchedEffect;onEpisode(next)}
    LaunchedEffect(playingEpisode){if(playingEpisode)positivaOpening=null}
    fun launchCatalogVideo(next:JSONObject){if(NexoTvParity.enabled){if(positivaOpening==null)positivaOpening=next}else onEpisode(next)}
    var positivaFocusedArtist by remember(picked){mutableStateOf("")}
    val group=groups.firstOrNull{it.name==picked}
    var episodes by remember(picked){mutableStateOf<List<JSONObject>>(emptyList())}
    var status by remember(picked){mutableStateOf("")}
    var reload by remember{mutableIntStateOf(0)}
    var pendingClip by remember(picked){mutableStateOf<JSONObject?>(null)}
    val back=remember{FocusRequester()}
    val first=entryFocus
    var categoryFocused by remember{mutableStateOf(false)}
    val categoryReveal by animateFloatAsState(if(categoryFocused)1f else 0f,tween(650,easing=FastOutSlowInEasing),label="v28CatalogReveal")
    val groupRequesters=remember(groups.map{it.name}){List(groups.size){FocusRequester()}}
    val targetGroup=if(NexoTvParity.enabled&&!categoryFocused)groups.firstOrNull()?.name else lastGroup.takeIf{g->groups.any{it.name==g}}?:groups.firstOrNull()?.name
    fun groupRequester(i:Int):FocusRequester=if(groups.getOrNull(i)?.name==targetGroup)first else groupRequesters.getOrElse(i){back}
    val episodeKeys=episodes.map{if(group?.top==true)NexoV23Top10.songKey(it)else it.str("videoId")}
    val episodeRequesters=remember(episodeKeys){List(episodeKeys.size){FocusRequester()}}
    val targetEpisode=lastEpisode.takeIf{it in episodeKeys}?:episodeKeys.firstOrNull()
    fun episodeRequester(i:Int):FocusRequester=if(episodeKeys.getOrNull(i)==targetEpisode)first else episodeRequesters.getOrElse(i){back}
    val catalogScroll=rememberScrollState()
    val episodeScroll=remember(picked){androidx.compose.foundation.ScrollState(0)}
    val context=androidx.compose.ui.platform.LocalContext.current
    val progressPrefs=remember{context.getSharedPreferences("nexo_v18_vod",0)}
    fun returnToCatalog(){picked=null;lastEpisode=""}
    LaunchedEffect(picked,owner,account.str("id"),profile,reload,playingEpisode){
        if(playingEpisode)return@LaunchedEffect
        val g=group?:return@LaunchedEffect
        status="Carregando…";if(!g.top)episodes=emptyList()
        try{
            if(g.top){
                if(owner.isNullOrBlank()||account.str("id").isBlank()){status="Entre com sua conta para ver suas músicas curtidas.";return@LaunchedEffect}
                if(profile.isNotBlank()){status="As curtidas deste perfil ainda não estão disponíveis separadamente.";return@LaunchedEffect}
                episodes=NexoV23Top10.read(context,owner,account.str("id"))
                try{NexoV23Top10.sync(context,services,owner,account.str("id"))}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){}
                episodes=NexoV23Top10.read(context,owner,account.str("id"))
                status=if(episodes.isEmpty())"Adicione músicas em Minha Rádio > Músicas curtidas." else ""
            }else{
                val items=mutableListOf<JSONObject>();var failed=false
                for(ch in g.rows){
                    val url=ch.str("url");val playlist=nexoCatalogPlaylist(url)
                    if(playlist!=null){
                        try{items.addAll(nexoV19Playlist(services,playlist))}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){failed=true;android.util.Log.w("NexoCatalog","Playlist indisponível: "+e.message)}
                    }else {val videoId=youtubeVideoId(url);if(videoId!=null)items.add(JSONObject().put("videoId",videoId).put("title",ch.str("name")).put("thumbnail",ch.str("cover_url")))else failed=true}
                }
                episodes=items.filter{it.str("videoId").matches(Regex("[A-Za-z0-9_-]{11}"))}.distinctBy{it.str("videoId")}.sortedByDescending{it.str("published")}
                status=if(episodes.isEmpty()){if(failed)"Não foi possível consultar os episódios. Tente novamente." else "Nenhum episódio disponível."}else if(failed)"Algumas playlists não puderam ser carregadas." else ""
            }
        }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){status="Não foi possível carregar o conteúdo. Tente novamente."}
    }
    val topRevision=NexoV23Top10.revision
    LaunchedEffect(topRevision,picked,playingEpisode){if(!playingEpisode&&group?.top==true&&!owner.isNullOrBlank()&&account.str("id").isNotBlank()){episodes=NexoV23Top10.read(context,owner,account.str("id"));status=if(episodes.isEmpty())"Adicione músicas em Minha Rádio > Músicas curtidas." else ""}}
    LaunchedEffect(pendingClip,active,picked){
        val row=pendingClip?:return@LaunchedEffect
        if(!active||group?.top!=true)return@LaunchedEffect
        val title=row.str("titulo").ifBlank{row.str("musica")}.ifBlank{row.str("title")}
        val video=kotlinx.coroutines.withTimeoutOrNull(9500L){services.v30FindAlternateClip(row.str("artista"),title,emptySet())}
        if(video==null){status="Clipe indisponível. Tente novamente mais tarde.";pendingClip=null;return@LaunchedEffect}
        val chosen=JSONObject(row.toString()).put("videoId",video).put("title",title).put("catalog",group.name)
        val fullQueue=episodes.map{if(NexoV23Top10.songKey(it)==NexoV23Top10.songKey(row))chosen else it}.filter{NexoV23Top10.playable(it)}.map{item->JSONObject(item.toString()).put("title",item.str("titulo").ifBlank{item.str("musica")}.ifBlank{item.str("title")}).put("catalog",group.name)}
        val queue=fullQueue.ifEmpty{listOf(chosen)}
        pendingClip=null;status="";launchCatalogVideo(JSONObject(chosen.toString()).put("v28Playlist",org.json.JSONArray(queue)).put("v23Playlist",org.json.JSONArray(queue)))
    }
    BackHandler(enabled=active&&group!=null){returnToCatalog()}
    LaunchedEffect(active,picked,episodes.size,playingEpisode){if(active&&!playingEpisode){withFrameNanos{};withFrameNanos{};if(group==null&&!categoryFocused){runCatching{back.requestFocus()}}else if(group==null||episodes.isNotEmpty()){val accepted:Any?=runCatching{first.requestFocus()}.getOrNull();if(accepted==null||accepted==false){delay(100);val retry:Any?=runCatching{first.requestFocus()}.getOrNull();if(retry==null||retry==false)runCatching{back.requestFocus()}}}else runCatching{back.requestFocus()}}}
    val selectedArtist=positivaFocusedArtist.takeIf{a->episodes.any{it.str("artista")==a}}?:episodes.firstOrNull().str("artista")
    val decoded=remember(picked,owner,account.str("id"),profile){mutableStateMapOf<String,R23ArtistPhoto>()}
    val attempted=remember(picked,owner,account.str("id"),profile){mutableStateMapOf<String,Long>()}
    val artists=episodes.map{it.str("artista")}.filter{it.isNotBlank()}.distinct().take(10)
    val approved=artists.associateWith{approvedBackgrounds[nexoBackgroundKey(it)]?.images.orEmpty()}
    LaunchedEffect(owner,account.str("id"),profile,selectedArtist,artists,picked,approved,playingEpisode){
        if(NexoTvParity.enabled&&group?.top==true&&!playingEpisode&&selectedArtist.isNotBlank()&&!owner.isNullOrBlank()&&account.str("id").isNotBlank()&&profile.isBlank()){
            while(!decoded.containsKey(selectedArtist)){
                val photo=r23LoadArtistPhoto(context,owner,account.str("id"),selectedArtist,approved[selectedArtist].orEmpty(),true)
                if(photo!=null){if(decoded.size>=3)decoded.keys.firstOrNull{it!=selectedArtist}?.let{decoded.remove(it)};decoded[selectedArtist]=photo;break}
                attempted[selectedArtist]=android.os.SystemClock.elapsedRealtime();delay(60_000L)
            }
            for(name in R23Rules.neighborOrder(artists,selectedArtist).filter{it!=selectedArtist}.take(2)){
                if(decoded.containsKey(name))continue
                val photo=r23LoadArtistPhoto(context,owner,account.str("id"),name,approved[name].orEmpty(),true)
                if(photo!=null&&decoded.size<3)decoded[name]=photo
            }
        }
    }
    val targetPhoto=decoded[selectedArtist]
    var currentPhoto by remember(picked,owner,account.str("id"),profile){mutableStateOf<R23ArtistPhoto?>(null)}
    var previousPhoto by remember(picked,owner,account.str("id"),profile){mutableStateOf<R23ArtistPhoto?>(null)}
    val photoFade=remember(picked){Animatable(1f)}
    LaunchedEffect(targetPhoto,selectedArtist,attempted[selectedArtist]){
        if(targetPhoto!=null&&targetPhoto!==currentPhoto){photoFade.snapTo(0f);previousPhoto=currentPhoto;currentPhoto=targetPhoto;photoFade.animateTo(1f,tween(650,easing=FastOutSlowInEasing));previousPhoto=null}
        else if(targetPhoto==null&&attempted[selectedArtist]!=null){photoFade.snapTo(0f);previousPhoto=currentPhoto;currentPhoto=null;photoFade.animateTo(1f,tween(650));previousPhoto=null}
    }
    val positivaSelectedCover=episodes.firstOrNull{it.str("artista")==selectedArtist}.str("capa")
    val positivaCatalogPalette=nexoCoverGradient(positivaSelectedCover,emptyList(),NexoTvParity.enabled&&group?.top==true&&!playingEpisode)
    var stableCatalogPalette by remember(picked){mutableStateOf(nexoStationPalette(accent))}
    LaunchedEffect(positivaCatalogPalette){if(positivaCatalogPalette.isNotEmpty())stableCatalogPalette=positivaCatalogPalette}
    val catalogGradientA by animateColorAsState(stableCatalogPalette.first(),tween(600),label="r22GradientA")
    val catalogGradientB by animateColorAsState(stableCatalogPalette.getOrElse(1){stableCatalogPalette.first()},tween(600),label="r22GradientB")
    val catalogGradientC by animateColorAsState(stableCatalogPalette.getOrElse(2){Color(0xFF111114)},tween(600),label="r22GradientC")
    if(!playingEpisode)Box(Modifier.fillMaxSize().alpha(positivaPageAlpha)){
        if(NexoTvParity.enabled&&group?.top==true){
            Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(catalogGradientA,catalogGradientB,catalogGradientC))))
            val oldImage=remember(previousPhoto){previousPhoto?.bitmap?.asImageBitmap()}
            val newImage=remember(currentPhoto){currentPhoto?.bitmap?.asImageBitmap()}
            Canvas(Modifier.fillMaxSize()){
                val dims=androidx.compose.ui.unit.IntSize(size.width.toInt().coerceAtLeast(1),size.height.toInt().coerceAtLeast(1))
                oldImage?.let{drawImage(it,dstSize=dims,alpha=(1f-photoFade.value)*.9f,filterQuality=androidx.compose.ui.graphics.FilterQuality.Medium)}
                newImage?.let{drawImage(it,dstSize=dims,alpha=photoFade.value*.9f,filterQuality=androidx.compose.ui.graphics.FilterQuality.Medium)}
            }
        }
        if(group==null){
            Copy("on demand",u,25,300,u.at(140,835f-(if(NexoTvParity.enabled)425f else 345f)*categoryReveal,1600,55))
            Row(u.at(105,900f-(if(NexoTvParity.enabled)430f else 350f)*categoryReveal,1645,if(NexoTvParity.enabled)600 else 530).onFocusChanged{if(it.hasFocus)categoryFocused=true}.focusGroup().then(Modifier.horizontalScroll(catalogScroll)).padding(start=u.space(40),end=u.space(40),top=u.space(36),bottom=u.space(36)),horizontalArrangement=Arrangement.spacedBy(u.space(36))){
                groups.forEachIndexed{index,g->key(g.name){
                    val row=g.rows.firstOrNull();val cover=safeImage(row.str("cover_url"));val logo=nexoV19CatalogLogo(row)
                    val fm=Modifier.focusRequester(groupRequester(index)).focusProperties{left=if(index>0)groupRequester(index-1)else FocusRequester.Cancel;right=if(index<groups.lastIndex)groupRequester(index+1)else back;down=back}
                    Column(horizontalAlignment=Alignment.CenterHorizontally){
                    NexoV18Card(u,Modifier.size(u.space(if(NexoTvParity.enabled)344 else 275),u.space(if(NexoTvParity.enabled)504 else 415)).then(fm),enabled=active,coverCard=true,onClick={lastGroup=g.name;picked=g.name}){
                        if(g.top){Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(accent,androidx.compose.ui.graphics.lerp(accent,Color.Black,.55f),Color(0xFF111114)))))
                            // Approved typographic option 02, fully rendered in Compose.
                            Copy("10",u,210,900,Modifier.align(Alignment.Center),color=Color.White.copy(alpha=.10f),align=TextAlign.Center)
                            Column(Modifier.fillMaxSize().padding(top=u.space(if(NexoTvParity.enabled)42 else 76),bottom=u.space(24)),horizontalAlignment=Alignment.CenterHorizontally){
                                Copy("S E U",u,if(NexoTvParity.enabled)27 else 31,500,Modifier.offset(y=u.space(if(NexoTvParity.enabled)12 else 0)))
                                Copy("TOP",u,if(NexoTvParity.enabled)67 else 76,800)
                                Copy("10",u,if(NexoTvParity.enabled)105 else 119,900,Modifier.offset(y=-u.space(if(NexoTvParity.enabled)33 else 25)))
                                Spacer(Modifier.weight(1f));if(!NexoTvParity.enabled)Copy("Seus videoclipes",u,16,400)
                            }
                        }else{
                            Artwork(cover,Modifier.fillMaxSize(),scale=ContentScale.Crop)
                            Box(Modifier.fillMaxWidth().height(u.space(145)).align(Alignment.BottomCenter).background(Brush.verticalGradient(listOf(Color.Transparent,Color.Black.copy(alpha=.85f)))))
                            if(logo!=null)Artwork(logo,Modifier.align(Alignment.BottomCenter).padding(u.space(20)).fillMaxWidth().height(u.space(147)))else Copy(g.name,u,30,700,Modifier.align(Alignment.BottomCenter).padding(u.space(20)),lines=3,align=TextAlign.Center)
                        }
                    if(NexoTvParity.enabled)NexoPositivaCategoryBadge(u,nexoPositivaCategory(data,g),Modifier.align(Alignment.BottomCenter).padding(bottom=u.space(26)))
                    }
                    }
                }}
            }
        }else{
            val row=group.rows.firstOrNull();val logo=nexoV19CatalogLogo(row);
            if(group.top){
                val credit=R27Rules.visibleCredit(currentPhoto?.credit.orEmpty().ifBlank{previousPhoto?.credit.orEmpty()})
                if(credit.isNotBlank())Copy(credit,u,15,400,u.at(1120,180,660,70),lines=3,color=Color.White.copy(alpha=.84f),align=TextAlign.End)
                if(NexoTvParity.enabled){
                    NexoPositivaTopSeal(u,accent,u.at(115,470,405,180))
                    Box(u.at(400,525,1,65).background(Color.White.copy(alpha=.25f)))
                    Column(u.at(430,513,1250,90),verticalArrangement=Arrangement.spacedBy(u.space(2))){episodes.map{it.str("artista").trim()}.filter{it.isNotBlank()}.distinctBy{it.lowercase()}.chunked(3).take(4).forEach{names->Copy(names.joinToString("  |  "),u,13,400,lines=1,color=Color.White.copy(alpha=.8f))}}
                }else Copy("♥  Seu Top10",u,42,700,u.at(115,525,1500,80))
            }else{
                val programName=remember(group.name){java.text.Normalizer.normalize(group.name,java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase().trim()}
                val catalogProgram=remember(data,programName){data.rows("programas").firstOrNull{p->val n=java.text.Normalizer.normalize(p.str("nome"),java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase().trim();n.isNotBlank()&&programName.isNotBlank()&&(n==programName||n.startsWith(programName+" ")||programName.startsWith(n+" "))}}
                val ids=catalogProgram.strings("apresentadores_ids").ifEmpty{listOf(catalogProgram.str("apresentador_id"))}
                val portraits=data.rows("apresentadores").filter{it.str("id") in ids}.mapNotNull{safeImage(it.str("foto"))}.distinct().ifEmpty{listOfNotNull(safeImage(catalogProgram.str("foto")))}
                val portraitContext=androidx.compose.ui.platform.LocalContext.current
                var readyPortraits by remember(portraits){mutableStateOf<List<android.graphics.Bitmap>>(emptyList())}
                var portraitIndex by remember(portraits){mutableIntStateOf(0)}
                LaunchedEffect(portraits){for(url in portraits){val result=coil.Coil.imageLoader(portraitContext).execute(coil.request.ImageRequest.Builder(portraitContext).data(url).size(700,930).allowHardware(false).build());val bmp=((result as? coil.request.SuccessResult)?.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap;if(bmp!=null)readyPortraits=readyPortraits+bmp};while(readyPortraits.size>1){delay(5000L);portraitIndex=(portraitIndex+1)%readyPortraits.size}}
                Crossfade(readyPortraits.getOrNull(portraitIndex),modifier=u.at(1120,100,700,930),animationSpec=tween(950,easing=FastOutSlowInEasing),label="programPortrait19"){photo->if(photo!=null)androidx.compose.foundation.Image(remember(photo){photo.asImageBitmap()},null,Modifier.fillMaxSize().alpha(.85f),contentScale=ContentScale.Fit)}
                if(logo!=null)coil.compose.AsyncImage(logo,null,u.at(115,355,350,205),alignment=Alignment.CenterStart,contentScale=ContentScale.Fit) else Copy(group.name,u,40,700,u.at(115,475,950,60))
                Copy(row.str("descricao"),u,21,400,u.at(115,565,900,85),lines=3)
            }
            Copy(if(group.top)if(NexoTvParity.enabled)"Sua playlist" else "Sua playlist de videoclipes" else "Episódios",u,26,600,u.at(115,650,1600,45))
            if(status.isNotBlank())Copy(status,u,23,400,u.at(115,610,1600,35),lines=2)
            val episodePitch=with(androidx.compose.ui.platform.LocalDensity.current){u.space(250).roundToPx()+u.space(20).roundToPx()}
            var focusedEpisode by remember(picked){mutableIntStateOf(0)}
            LaunchedEffect(focusedEpisode,group.top,episodes.size,episodePitch){if(group.top&&episodes.isNotEmpty())episodeScroll.animateScrollTo((focusedEpisode-5).coerceIn(0,(episodes.size-6).coerceAtLeast(0))*episodePitch,tween(380,easing=FastOutSlowInEasing))}
            if(episodes.isNotEmpty())Row(u.at(105,700,if(group.top)1620 else 1645,330).clipToBounds().horizontalScroll(episodeScroll).padding(start=u.space(10),top=u.space(10),bottom=u.space(10),end=u.space(10)),horizontalArrangement=Arrangement.spacedBy(u.space(20))){
                episodes.forEachIndexed{i,item->key(if(group.top)NexoV23Top10.songKey(item) else item.str("videoId")){
                    val id=if(group.top)NexoV23Top10.songKey(item) else item.str("videoId");val focusId=if(lastEpisode.isNotBlank())lastEpisode else if(group.top)episodes.firstOrNull()?.let{NexoV23Top10.songKey(it)}.orEmpty() else episodes.firstOrNull().str("videoId")
                    val fm=Modifier.focusRequester(episodeRequester(i)).focusProperties{left=if(i>0)episodeRequester(i-1)else FocusRequester.Cancel;right=if(i<episodes.lastIndex)episodeRequester(i+1)else back;down=back}
                    var cardFocused by remember(id){mutableStateOf(false)}
                    val w=if(group.top)250 else 370
                    val cardMotion=animateFloatAsState(if(group.top&&i<focusedEpisode)-9f else if(group.top&&i>focusedEpisode)9f else 0f,tween(290,easing=FastOutSlowInEasing),label="r23TopCardMotion")
                    val title=if(group.top)item.str("titulo").ifBlank{item.str("musica")} else item.str("title")
                    NexoV18Card(u,Modifier.size(u.space(w),u.space(310)).graphicsLayer{translationX=u.space(cardMotion.value).toPx()}.then(fm).then(if(group.top)Modifier.onFocusChanged{cardFocused=it.isFocused;if(it.isFocused){focusedEpisode=i;if(NexoTvParity.enabled)positivaFocusedArtist=item.str("artista")}}.pointerInput(item.str("artista")){awaitPointerEventScope{while(true){val event=awaitPointerEvent();if(event.type==androidx.compose.ui.input.pointer.PointerEventType.Enter)positivaFocusedArtist=item.str("artista")}}}else Modifier),enabled=active,cardAccent=accent.takeIf{NexoTvParity.enabled},episodeTint=!group.top,onClick={lastEpisode=id;if(group.top&&!NexoV23Top10.playable(item)){if(pendingClip==null){status="Buscando clipe…";pendingClip=item}}else{val chosen=JSONObject(item.toString()).put("catalog",group.name);if(group.top){chosen.put("title",item.str("titulo").ifBlank{item.str("musica")})};val fullQueue=episodes.filter{if(group.top)NexoV23Top10.playable(it)else it.str("videoId").isNotBlank()}.map{row->JSONObject(row.toString()).put("title",if(group.top)row.str("titulo").ifBlank{row.str("musica")}else row.str("title")).put("catalog",group.name)};chosen.put("v28Playlist",org.json.JSONArray(fullQueue));if(group.top)chosen.put("v23Playlist",org.json.JSONArray(fullQueue));launchCatalogVideo(chosen)}}){
                        Column(Modifier.fillMaxSize().padding(u.space(10)),verticalArrangement=Arrangement.spacedBy(u.space(10))){
                            Artwork(safeImage(if(group.top)item.str("capa") else item.str("thumbnail")),Modifier.fillMaxWidth().height(u.space(if(group.top)200 else 170)).clip(u.round(10)),scale=ContentScale.Crop)
                            if(group.top)R25RankMetadata(u,i+1,title,item.str("artista"),accent,active&&cardFocused) else {
                                Copy(title,u,23,600,lines=3)
                                Copy(item.str("published").take(10).split("-").reversed().joinToString("/"),u,18,400,lines=2)
                            }
                            if(!group.top){val seconds=progressPrefs.getFloat(nexoVodKey(owner,account.str("id"),profile,id),0f);if(seconds>3f)Copy("Continuar de ${nexoVodTime(seconds.toDouble())}",u,18,400,color=Color(0xFFCCCCCC))}
                        }
                    }
                }}
            }
            if(episodes.isEmpty()&&status.startsWith("Não foi"))GlassButton(u,"Tentar novamente",u.at(115,700,300,60),enabled=active){reload++}
        }
        GlassButton(u,"",u.at(1766,950,56,56).focusRequester(back).then(if(group!=null&&episodes.isEmpty())Modifier.focusRequester(first)else Modifier).focusProperties{down=if(group==null&&groups.isNotEmpty())groupRequester(0) else FocusRequester.Cancel;up=if(group==null||episodes.isNotEmpty())first else FocusRequester.Cancel;left=if(group==null||episodes.isNotEmpty())first else FocusRequester.Cancel},icon="left",enabled=active){if(group!=null)returnToCatalog()else onBack()}
    }
}
internal fun nexoVodKey(owner:String?,user:String,profile:String,id:String)="${owner.orEmpty()}|$user|$profile|$id"
internal fun nexoVodTime(value:Double):String{val s=value.takeIf{it.isFinite()&&it>=0}?.toLong()?:0L;return if(s>=3600)String.format(java.util.Locale.ROOT,"%d:%02d:%02d",s/3600,s/60%60,s%60)else String.format(java.util.Locale.ROOT,"%02d:%02d",s/60,s%60)}

@Composable internal fun NexoV18VodPlayer(episode:JSONObject,owner:String?,user:String,profile:String,logo:String?,stationName:String,avatar:Any,weather:JSONObject?,payload:JSONObject?,program:JSONObject?,presenter:JSONObject?,pauseImage:String?,foreground:Boolean,inputSerial:Int,onComplete:()->Unit={},playlist:List<JSONObject> = listOf(episode),playlistIndex:Int=0,onSelectVideo:(Int)->Unit={},spectrum:PcmSpectrum,resolveAlternate:suspend (JSONObject,Set<String>)->String?={_,_->null},brandShown:MutableState<Boolean>?=null,automaticNext:Boolean=false,listenerName15:String="",onClose:()->Unit){
    val context=androidx.compose.ui.platform.LocalContext.current
    val prefs=remember{context.getSharedPreferences("nexo_v18_vod",0)}
    val id=episode.str("videoId")
    val progressKey=nexoVodKey(owner,user,profile,id)
    val top10=episode.str("catalog").contains("Top",true)||episode.optBoolean("v23Auto")
    // Top 10 is a music playlist: always start the selected clip from zero.
    // Other on-demand shows retain their existing resume behavior.
    val initial=remember(progressKey,top10){
        val saved=prefs.getFloat(progressKey,0f).toDouble().takeIf{it.isFinite()&&it>=0.0}?:0.0
        val known=prefs.getLong("v29-duration:$id",0L)
        if(top10||(known>0L&&saved>=known-2.0))0.0 else saved
    }
    val clock=remember(progressKey){V29VodClock(initial)}
    var revealed by remember(id){mutableStateOf(false)}
    var activeVideoId by remember(progressKey){mutableStateOf(prefs.getString("v30-confirmed:"+progressKey,id)?.takeIf{it.matches(Regex("[A-Za-z0-9_-]{11}"))}?:id)}
    var retrySerial by remember(id){mutableIntStateOf(0)}
    var retryStart by remember(id){mutableStateOf(initial)}
    var recovering by remember(id){mutableStateOf(false)}
    var recoveries by remember(id){mutableIntStateOf(0)}
    val failedIds=remember(id){mutableSetOf<String>()}
    val retriedIds=remember(id){mutableSetOf<String>()}
    val cachedDuration=remember(id){longArrayOf(prefs.getLong("v29-duration:$id",0L))}
    var requested by remember(id){mutableStateOf(true)}
    var playing by remember(id){mutableStateOf(false)}
    var ended by remember(id){mutableStateOf(false)}
    var error by remember(id){mutableStateOf<String?>(null)}
    var pauseAds by remember(id){mutableStateOf(false)}
    var controls by remember(id){mutableStateOf(!automaticNext)}
    val persistentBrand=NexoTvParity.enabled&&top10
    LaunchedEffect(controls,persistentBrand){if(persistentBrand&&!controls&&brandShown?.value!=true){delay(500);brandShown?.value=true}}
    if(NexoTvParity.enabled)NexoVodFrameDiagnostics(controls)
    var seek by remember(id){mutableStateOf<Pair<Int,Double>?>(null)}
    var serial by remember(id){mutableIntStateOf(0)}
    val positivaVod=NexoTvParity.enabled
    var scrubPosition by remember(id){mutableStateOf<Double?>(null)}
    var scrubSpeed by remember(id){mutableIntStateOf(0)}
    var scrubButtonFocus by remember(id){mutableStateOf(0)}
    val timelineFocus=remember{FocusRequester()}
    val playFocus=remember{FocusRequester()}
    val playlistFocus=remember{FocusRequester()}
    val listEntry=remember{FocusRequester()}
    var playlistOpen by remember(id){mutableStateOf(false)}
    var hoverVideo by remember(id){mutableIntStateOf(-1)}
    var restorePlaylistFocus by remember(id){mutableStateOf(false)}
    fun closePlaylist(){playlistOpen=false;hoverVideo=-1;restorePlaylistFocus=true}
    LaunchedEffect(playlistOpen,restorePlaylistFocus){if(!playlistOpen&&restorePlaylistFocus){withFrameNanos{};runCatching{playlistFocus.requestFocus()};restorePlaylistFocus=false}}
    val focusManager=LocalFocusManager.current
    fun save(){prefs.edit().putFloat(progressKey,if(ended)0f else clock.position.toFloat().coerceAtLeast(0f)).apply()}
    fun close(){save();onClose()}
    fun move(delta:Double){if(clock.duration>0){seek=(++serial) to (clock.position+delta).coerceIn(0.0,(clock.duration-1).coerceAtLeast(0.0));ended=false}}
    fun scrubLimit(p:Double)=p.coerceIn(0.0,(clock.duration-1).coerceAtLeast(0.0))
    fun scrubStep(direction:Int){if(clock.hasDuration){scrubSpeed=0;scrubPosition=scrubLimit((scrubPosition?:clock.position)+direction*5.0)}}
    fun scrubAccelerate(direction:Int){if(clock.hasDuration){if(scrubPosition==null)scrubPosition=clock.position;scrubSpeed=direction*(if(scrubSpeed*direction>0)(kotlin.math.abs(scrubSpeed)+1).coerceAtMost(3) else 1)}}
    fun scrubCommit(){val p=scrubPosition?:return;scrubSpeed=0;scrubPosition=null;seek=(++serial) to scrubLimit(p);ended=false;requested=true;pauseAds=false;controls=true}
    fun scrubCancel(){scrubSpeed=0;scrubPosition=null}
    fun Modifier.positivaSeekKeys()=onPreviewKeyEvent{e->if(positivaVod&&scrubPosition!=null&&e.type==KeyEventType.KeyDown)when(e.key){Key.DirectionLeft->{scrubAccelerate(-1);true};Key.DirectionRight->{scrubAccelerate(1);true};else->false}else false}
    LaunchedEffect(scrubSpeed,id){while(scrubSpeed!=0){delay(250);val speed=when(kotlin.math.abs(scrubSpeed)){1->1.0;2->1.5;else->2.0};scrubPosition=scrubLimit((scrubPosition?:clock.position)+kotlin.math.sign(scrubSpeed.toDouble())*.25*speed);if(scrubPosition==0.0||scrubPosition==scrubLimit(clock.duration))scrubSpeed=0}}
    LaunchedEffect(requested,playing,revealed,pauseImage){if(!requested&&!playing&&revealed&&pauseImage!=null&&!ended&&error==null)pauseAds=true}
    fun toggle(){if(requested){requested=false;pauseAds=false;save()}else{if(ended){seek=(++serial) to 0.0;ended=false;clock.reset(0.0)};pauseAds=false;requested=true;controls=true}}
    // Keep one decoder. Retry a transient failure once; for Top 10 only, look
    // for another matching official clip if the current ID cannot be played.
    fun restartVideo(next:String,at:Double){
        activeVideoId=next;retryStart=at;clock.reset(at);playing=false;revealed=false;ended=false;seek=null;pauseAds=false;requested=true;retrySerial++;error=null;recovering=false;controls=true
    }
    LaunchedEffect(error,foreground){
        val failure=error?:return@LaunchedEffect
        if(!foreground)return@LaunchedEffect
        val rejected=failure.contains("não permite",true)||failure.contains("(100)")||failure.contains("(2)")
        if(recoveries<3){
            recovering=true
            try{
                val failed=activeVideoId
                if(!rejected&&retriedIds.add(failed)){
                    recoveries++;delay(450L)
                    val retryAt=if(!revealed||failure.contains("antes de confirmar",true)||(clock.duration>0.0&&clock.position>=clock.duration-2.0))0.0 else clock.position
                    restartVideo(failed,retryAt);return@LaunchedEffect
                }
                failedIds.add(failed)
                if(top10){
                    if(prefs.getString("v30-confirmed:"+progressKey,null)==failed)prefs.edit().remove("v30-confirmed:"+progressKey).apply()
                    val alternative=if(id !in failedIds&&id!=failed)id else kotlinx.coroutines.withTimeoutOrNull(9500L){resolveAlternate(episode,failedIds.toSet())}
                    if(alternative!=null&&alternative !in failedIds&&alternative.matches(Regex("[A-Za-z0-9_-]{11}"))){recoveries++;restartVideo(alternative,0.0);return@LaunchedEffect}
                }
            }finally{recovering=false}
        }
        // V32: exhausted recovery stays on the clip with retry/next controls.
        // Only a verified terminal event may advance the Top 10 automatically.
    }
    LaunchedEffect(revealed,playlistIndex){
        if(revealed){delay(1500L);val next=playlist.getOrNull(playlistIndex+1);val cover=safeImage(next.str("capa").ifBlank{next.str("thumbnail")});if(cover!=null)coil.Coil.imageLoader(context).enqueue(coil.request.ImageRequest.Builder(context).data(cover).size(320,320).build())}
    }
    DisposableEffect(progressKey){onDispose{save()}}
    LaunchedEffect(progressKey){while(true){delay(5000);save()}}
    var lastVodInput by remember(id){mutableIntStateOf(inputSerial)}
    LaunchedEffect(inputSerial,requested,error,pauseAds,revealed,playlistOpen,scrubPosition!=null){if(!pauseAds){if(!persistentBrand||inputSerial!=lastVodInput||error!=null||!requested||playlistOpen||scrubPosition!=null)controls=true;lastVodInput=inputSerial;if(requested&&revealed&&error==null&&!playlistOpen&&scrubPosition==null&&controls){delay(8000);controls=false;focusManager.clearFocus(force=true)}}}
    var clipInfo by remember(id){mutableStateOf(false)}
    val positivaNext=playlist.getOrNull(playlistIndex+1)
    val positivaNextInfo by remember(clock,persistentBrand,positivaNext){derivedStateOf{persistentBrand&&positivaNext!=null&&clock.hasDuration&&(clock.totalSeconds-clock.seconds).coerceAtLeast(0L) in 21L..30L}}
    LaunchedEffect(id,revealed){if(persistentBrand&&revealed){delay(if(automaticNext)5000 else 4000);clipInfo=true;delay(7000);clipInfo=false}}
    LaunchedEffect(controls,pauseAds,revealed,error,recovering){if(controls&&!pauseAds&&(revealed||error!=null&&!recovering)){withFrameNanos{};runCatching{playFocus.requestFocus()}}}
    BackHandler{if(scrubPosition!=null){scrubCancel()}else if(playlistOpen){closePlaylist()}else if(pauseAds){pauseAds=false;requested=true;controls=true}else if(!controls){controls=true}else close()}
    var mounted by remember(id){mutableStateOf(false)}
    LaunchedEffect(id){withFrameNanos{};mounted=true}
    LaunchedEffect(activeVideoId,retrySerial,mounted,playing,error,requested,foreground){if(mounted&&requested&&foreground&&!playing&&error==null){delay(35000);if(!playing){error="Não foi possível iniciar o vídeo. Volte e tente novamente.";requested=false}}}
    Box(Modifier.fillMaxSize().background(Color.Black).zIndex(40f)){

        if(mounted&&error==null)key(activeVideoId,retrySerial){val session=retrySerial;val sessionVideo=activeVideoId;NativeYoutubeEmbed(sessionVideo,Modifier.fillMaxSize(),requested&&foreground&&!pauseAds,false,{isPlaying->if(session==retrySerial&&sessionVideo==activeVideoId){playing=isPlaying;if(isPlaying&&!revealed){revealed=true;if(top10&&activeVideoId!=id)prefs.edit().putString("v30-confirmed:"+progressKey,activeVideoId).apply()}}},{if(session==retrySerial&&sessionVideo==activeVideoId&&it!=null)error=it},vod=true,startAt=retryStart,seek=seek,onTimeline={p,d,finished->if(session==retrySerial&&sessionVideo==activeVideoId){clock.update(p,d);if(d.isFinite()&&d>=1&&cachedDuration[0]!=d.toLong()){cachedDuration[0]=d.toLong();prefs.edit().putLong("v29-duration:$id",cachedDuration[0]).apply()};if(finished&&!ended&&revealed&&requested){ended=true;requested=false;controls=true;onComplete()}}})}
        TvViewport(Modifier.fillMaxSize()){u->
            // Do not cover a decoder that already presents a frame.
            if(((!revealed&&error==null)||recovering)&&!pauseAds)NativeSpinner(u,u.at(928,508,64,64))
            val showControls=(controls&&revealed)||(error!=null&&!recovering)
            if(showControls || !NexoTvParity.enabled) Box(Modifier.fillMaxSize().then(if(NexoTvParity.enabled)Modifier else Modifier.drawWithContent{if(showControls)drawContent()})){
                Box(u.at(0,0,1920,175).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha=.66f),Color.Transparent))))
                Box(u.at(0,695,1920,385).background(Brush.verticalGradient(listOf(Color.Transparent,Color.Black.copy(alpha=.82f)))))
                CompositionLocalProvider(LocalControlsEnabled provides false){Header(u,if(persistentBrand)null else logo,episode.str("title"),episode.str("artista"),episode.str("capa"),playing,nexoStationAccent(),Screen.CATALOG,weather,Modifier,spectrum,{}, {}, {},lightweight=true)}
                if(positivaVod)NexoPositivaTimeline(u,clock,showControls&&!pauseAds&&!playlistOpen,timelineFocus,playFocus,scrubPosition,scrubSpeed,{scrubStep(it)},{scrubCommit()}) else V29VodTimeline(u,clock,showControls)
                CompositionLocalProvider(LocalControlsEnabled provides (showControls&&!pauseAds&&!playlistOpen)){
                    Row(u.at(105,960,1250,66),horizontalArrangement=Arrangement.spacedBy(u.space(15)),verticalAlignment=Alignment.CenterVertically){
                        GlassButton(u,if(positivaVod)"" else "Voltar",if(positivaVod)Modifier.size(u.space(65)) else Modifier.height(u.space(58)),icon="left"){close()}
                        GlassButton(u,if(positivaVod)"◀◀" else "−10s",Modifier.height(u.space(58)).positivaSeekKeys().onFocusChanged{if(it.isFocused)scrubButtonFocus=-1 else if(scrubButtonFocus==-1){scrubButtonFocus=0;if(scrubPosition!=null)scrubCommit()}}.then(if(positivaVod)Modifier.focusProperties{up=timelineFocus}else Modifier),enabled=clock.hasDuration){if(positivaVod){if(scrubPosition!=null)scrubCommit()else scrubAccelerate(-1)}else move(-10.0)}
                        GlassButton(u,"",Modifier.size(u.space(65)).focusRequester(playFocus).then(if(positivaVod)Modifier.focusProperties{up=timelineFocus}else Modifier),icon=if(requested&&error==null)"pause"else "play",loading=showControls&&requested&&!playing&&error==null){if(scrubPosition!=null)scrubCommit()else if(error==null)toggle()else{recoveries=0;failedIds.clear();retriedIds.clear();restartVideo(id,0.0)}}
                        GlassButton(u,if(positivaVod)"▶▶" else "+10s",Modifier.height(u.space(58)).positivaSeekKeys().onFocusChanged{if(it.isFocused)scrubButtonFocus=1 else if(scrubButtonFocus==1){scrubButtonFocus=0;if(scrubPosition!=null)scrubCommit()}}.then(if(positivaVod)Modifier.focusProperties{up=timelineFocus}else Modifier),enabled=clock.hasDuration){if(positivaVod){if(scrubPosition!=null)scrubCommit()else scrubAccelerate(1)}else move(10.0)}
                    }
                    if(playlist.isNotEmpty()){
                        fun select(index:Int){if(index in playlist.indices){save();closePlaylist();if(index!=playlistIndex)onSelectVideo(index)}}

                        Row(u.at(1490,960,325,66),horizontalArrangement=Arrangement.spacedBy(u.space(12)),verticalAlignment=Alignment.CenterVertically){
                            GlassButton(u,"|◀",Modifier.size(u.space(76),u.space(58)).onFocusChanged{hoverVideo=if(it.isFocused)playlistIndex-1 else -1},enabled=playlistIndex>0){select(playlistIndex-1)}
                            GlassButton(u,"☰",Modifier.size(u.space(76),u.space(58)).focusRequester(playlistFocus)){if(playlistOpen)closePlaylist()else{hoverVideo=-1;playlistOpen=true}}
                            GlassButton(u,"▶|",Modifier.size(u.space(76),u.space(58)).onFocusChanged{hoverVideo=if(it.isFocused)playlistIndex+1 else -1},enabled=playlistIndex<playlist.lastIndex){select(playlistIndex+1)}
                        }

                    }

                }
                if(persistentBrand)NexoPositivaClipInfo(u,episode,u.at(105,760,1150,120))else V29VodInfo(u,episode,playlist.getOrNull(hoverVideo),hoverVideo<playlistIndex,showControls)
            }
            if(persistentBrand)AnimatedVisibility(clipInfo&&!positivaNextInfo&&!showControls&&!pauseAds,modifier=u.at(105,890,1150,125),enter=fadeIn(tween(240))+slideInVertically(tween(240)){it/3},exit=fadeOut(tween(220))+slideOutVertically(tween(220)){it/3}){NexoPositivaClipInfo(u,episode,Modifier.fillMaxSize())}
            if(persistentBrand&&positivaNext!=null)AnimatedVisibility(positivaNextInfo&&!showControls&&!pauseAds,modifier=u.at(105,890,1150,125),enter=fadeIn(tween(240))+slideInVertically(tween(240)){it/3},exit=fadeOut(tween(220))+slideOutVertically(tween(220)){it/3}){NexoPositivaClipInfo(u,positivaNext,Modifier.fillMaxSize(),next=true)}
            V29VodPlaylist(u,playlist,playlistIndex,playlistOpen&&controls&&!pauseAds,prefs,listEntry){index->
                if(index in playlist.indices){save();closePlaylist();if(index!=playlistIndex)onSelectVideo(index)}
            }
            if(error!=null&&!recovering)Box(Modifier.align(Alignment.Center).background(Color(0xFF242529),u.round(24)).padding(u.space(30))){Copy(error.orEmpty(),u,26,400,lines=3,align=TextAlign.Center)}
        }
        NativePauseAds(pauseAds&&pauseImage!=null,pauseImage,program,presenter,payload,pausedEpisode=episode.takeIf{top10},pausedListener=listenerName15){pauseAds=false;requested=true;controls=true}
    }
}

// NEXO_LOCAL_V18_20261202

@Composable private fun nexoV19PresenterDrift(u:TvUnits,enabled:Boolean):Modifier {
    val drift=remember{Animatable(0f)}
    LaunchedEffect(enabled){
        if(!enabled){drift.snapTo(0f);return@LaunchedEffect}
        while(true){drift.animateTo(1f,tween(8000,easing=FastOutSlowInEasing));drift.animateTo(0f,tween(8000,easing=FastOutSlowInEasing))}
    }
    return Modifier.graphicsLayer{translationX=-u.space(70).toPx()*drift.value}
}
// NEXO_LOCAL_V19_20261202

// NEXO_LOCAL_V20_20261202

// NEXO_LOCAL_V21_20261202

// NEXO_LOCAL_V22_20261202

// NEXO_LOCAL_V23_20261203

// NEXO_LOCAL_V24_20261203

// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V26_20261203

// NEXO_LOCAL_V27_20261203

// NEXO_LOCAL_V28_20261203

// The media bridge writes raw time without invalidating the whole overlay. Only the
// isolated timeline subscribes to whole seconds; save and seek use exact samples.
private class V29VodClock(initial:Double){
    var position=initial;private set
    var duration=0.0;private set
    var seconds by mutableLongStateOf(initial.toLong());private set
    var totalSeconds by mutableLongStateOf(0L);private set
    var hasDuration by mutableStateOf(false);private set
    fun reset(p:Double){position=p;duration=0.0;seconds=p.toLong();totalSeconds=0L;hasDuration=false}
    fun update(p:Double,d:Double){
        if(p.isFinite()&&p>=0){position=p;val tick=p.toLong();if(seconds!=tick)seconds=tick}
        if(d.isFinite()&&d>0){duration=d;val tick=d.toLong();if(totalSeconds!=tick)totalSeconds=tick;hasDuration=true}
    }
}
@Composable private fun NexoVodFrameDiagnostics(controls:Boolean){
    val context=androidx.compose.ui.platform.LocalContext.current
    val latestControls by rememberUpdatedState(controls)
    DisposableEffect(context){
        val window=(context as? android.app.Activity)?.window
        val thread=android.os.HandlerThread("NexoVodFrames").apply{start()}
        val handler=android.os.Handler(thread.looper)
        val counts=LongArray(2);val slow=LongArray(2)
        val listener=android.view.Window.OnFrameMetricsAvailableListener{_,metrics,dropped->
            val i=if(latestControls)1 else 0
            val ns=metrics.getMetric(android.view.FrameMetrics.TOTAL_DURATION)
            if(ns>0){counts[i]++;if(ns>33_333_333L)slow[i]++}
            if(counts[i]>=120){android.util.Log.i("NexoVodPerf","controls="+(i==1)+" frames="+counts[i]+" over33ms="+slow[i]+" metricsDropped="+dropped);counts[i]=0;slow[i]=0}
        }
        window?.addOnFrameMetricsAvailableListener(listener,handler)
        onDispose{window?.removeOnFrameMetricsAvailableListener(listener);thread.quitSafely()}
    }
}
@Composable internal fun NexoPositivaVodBrand(logo:String?,showSeal:Boolean,listener:String){
    Box(Modifier.fillMaxSize().zIndex(41f)){
        TvViewport(Modifier.fillMaxSize()){u->
            if(logo!=null)AsyncImage(logo,null,u.at(100,63,90,90),contentScale=ContentScale.Fit)
            AnimatedVisibility(showSeal,modifier=u.at(197,61,330,160),enter=fadeIn(tween(250))+slideInHorizontally(tween(300)){ -it/2 }){Column(verticalArrangement=Arrangement.spacedBy(u.space(2))){NexoPositivaTopSeal(u,nexoStationAccent(),compact=true);if(listener.isNotBlank())Box(Modifier.background(nexoStationAccent(),CircleShape).padding(horizontal=u.space(12),vertical=u.space(4))){Copy(listener,u,15,600,lines=1,color=r28BadgeInk())}}}
        }
    }
}
@Composable private fun NexoPositivaTimeline(u:TvUnits,clock:V29VodClock,enabled:Boolean,focus:FocusRequester,play:FocusRequester,preview:Double?,speed:Int,onStep:(Int)->Unit,onCommit:()->Unit){
    var focused by remember{mutableStateOf(false)}
    val position=preview?:clock.seconds.toDouble()
    val total=clock.totalSeconds
    Box(u.at(105,875,1710,45).focusRequester(focus).focusProperties{down=play;up=FocusRequester.Cancel;canFocus=enabled&&clock.hasDuration}.onFocusChanged{focused=it.isFocused}.onPreviewKeyEvent{e->
        if(e.type==KeyEventType.KeyDown)when(e.key){Key.DirectionLeft->{onStep(-1);true};Key.DirectionRight->{onStep(1);true};Key.DirectionCenter,Key.Enter->{onCommit();true};else->false}else false
    }.focusable(enabled&&clock.hasDuration),contentAlignment=Alignment.Center){
        Canvas(Modifier.fillMaxWidth().height(u.space(if(focused||preview!=null)14 else 9))){
            val radius=CornerRadius(size.height/2);drawRoundRect(Color.White.copy(alpha=.30f),cornerRadius=radius)
            val fraction=if(total>0)(position/total).toFloat().coerceIn(0f,1f)else 0f
            if(fraction>0f)drawRoundRect(nexoStationAccent(),size=Size(size.width*fraction,size.height),cornerRadius=radius)
        }
    }
    Copy(nexoVodTime(position),u,20,400,u.at(105,912,230,35))
    if(preview!=null)Copy(if(speed==0)"OK para confirmar" else (if(speed<0)"◀ " else "▶ ")+when(kotlin.math.abs(speed)){1->"1x";2->"1,5x";else->"2x"}+"  •  OK para confirmar",u,20,500,u.at(650,912,620,35),align=TextAlign.Center)
    Copy(nexoVodTime(total.toDouble()),u,20,400,u.at(1560,912,255,35),align=TextAlign.End)
}
@Composable private fun V29VodTimeline(u:TvUnits,clock:V29VodClock,visible:Boolean){
    Canvas(u.at(105,893,1710,9)){
        val radius=androidx.compose.ui.geometry.CornerRadius(size.height/2)
        drawRoundRect(Color.White.copy(alpha=.30f),cornerRadius=radius)
        val total=clock.totalSeconds
        val fraction=if(total>0)(clock.seconds.toFloat()/total).coerceIn(0f,1f) else 0f
        if(fraction>0f)drawRoundRect(nexoStationAccent(),size=androidx.compose.ui.geometry.Size(size.width*fraction,size.height),cornerRadius=radius)
    }
    Copy(nexoVodTime(if(visible)clock.seconds.toDouble() else 0.0),u,20,400,u.at(105,912,230,35))
    Copy(nexoVodTime(if(visible)clock.totalSeconds.toDouble() else 0.0),u,20,400,u.at(1560,912,255,35),align=TextAlign.End)
}
@Composable private fun NexoPositivaBetweenClips(u:TvUnits,episode:JSONObject){
    val progress=remember{Animatable(0f)}
    LaunchedEffect(Unit){progress.animateTo(1f,tween(1200,easing=LinearEasing))}
    Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(0xFFCF171D),Color(0xFF6D1016),Color(0xFF111114))))){
        Column(u.at(115,350,840,420),verticalArrangement=Arrangement.spacedBy(u.space(22))){
            Copy("JÁ VAI COMEÇAR",u,29,500,color=Color.White.copy(alpha=.75f))
            Copy(episode.str("title"),u,88,900,lines=3)
            Copy(episode.str("artista").ifBlank{episode.str("artist")},u,40,400,lines=2)
        }
        Artwork(safeImage(episode.str("capa")).ifBlankCompat(safeImage(episode.str("thumbnail"))),u.at(1035,267,663,663).clip(u.round(36)),scale=ContentScale.Crop)
        Box(u.at(570,110,1245,7).clip(CircleShape).background(Color.White.copy(alpha=.22f))){Box(Modifier.fillMaxWidth(progress.value).fillMaxHeight().background(Color.White,CircleShape))}
    }
}
@Composable private fun NexoPositivaClipInfo(u:TvUnits,episode:JSONObject,modifier:Modifier,next:Boolean=false){Row(modifier,verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(18))){Artwork(safeImage(episode.str("capa")).ifBlankCompat(safeImage(episode.str("thumbnail"))),Modifier.size(u.space(104)).clip(u.round(22)),scale=ContentScale.Crop);Column{if(next)Box(Modifier.border(u.space(1),Color.White,CircleShape).padding(horizontal=u.space(13),vertical=u.space(4))){Copy("Próxima música",u,17,500)};Copy(episode.str("title"),u,35,700);Copy(episode.str("artista").ifBlank{episode.str("artist")},u,23,400)}}}
private fun String?.ifBlankCompat(other:String?):String?=this?.takeIf{it.isNotBlank()}?:other
@Composable private fun V29VodInfo(u:TvUnits,episode:JSONObject,target:JSONObject?,previous:Boolean,visible:Boolean){
    // Restrict animation to text region. Never animate or blur the entire video surface.
    Box(u.at(105,if(NexoTvParity.enabled&&episode.str("catalog").contains("Top",true))782 else if(NexoTvParity.enabled)735 else 710,1150,if(NexoTvParity.enabled&&episode.str("catalog").contains("Top",true))110 else 165)){
        Column(Modifier.fillMaxSize(),verticalArrangement=Arrangement.spacedBy(u.space(8))){
            if(!NexoTvParity.enabled||!episode.str("catalog").contains("Top",true)) Box(Modifier.border(u.space(1),Color.White,u.round(22)).padding(horizontal=u.space(15),vertical=u.space(6))){Copy(if(episode.str("catalog").contains("Top",true))"Seu top 10" else episode.str("catalog"),u,21,400,lines=1)}
            Copy(episode.str("title"),u,37,700,lines=1)
            Copy(episode.str("artista").ifBlank{episode.str("artist")},u,23,300,lines=1)
        }
    }
    // The adjacent preview uses exactly the same title/artist baseline as the current track.
    var lastTarget by remember{mutableStateOf<JSONObject?>(null)}
    var lastPrevious by remember{mutableStateOf(false)}
    LaunchedEffect(target,previous){if(target!=null){lastTarget=target;lastPrevious=previous}}
    AnimatedVisibility(visible&&target!=null,modifier=u.at(1250,710,565,165),enter=fadeIn(tween(140))+androidx.compose.animation.slideInVertically(tween(170)){it/10},exit=fadeOut(tween(130))+androidx.compose.animation.slideOutVertically(tween(150)){it/10}){
        val item=target?:lastTarget
        Column(Modifier.fillMaxSize(),horizontalAlignment=Alignment.End,verticalArrangement=Arrangement.spacedBy(u.space(8))){
            Box(Modifier.background(Color.White,u.round(22)).padding(horizontal=u.space(15),vertical=u.space(6))){Copy(if(if(target!=null)previous else lastPrevious)"anterior" else "próxima",u,21,400,color=Color(0xFF666666))}
            Copy(item.str("title"),u,37,700,lines=1,align=TextAlign.End)
            Copy(item.str("artista").ifBlank{item.str("artist")},u,23,300,lines=1,align=TextAlign.End)
        }
    }
}
private fun v29PlaylistDuration(row:JSONObject,prefs:android.content.SharedPreferences):String{
    val actual=prefs.getLong("v29-duration:"+row.str("videoId"),0L)
    if(actual>0)return nexoVodTime(actual.toDouble())
    for(field in listOf("durationSeconds","duration_seconds","duracao","duration")){
        val raw=row.str(field).trim();if(raw.isBlank())continue
        val seconds=raw.toDoubleOrNull()?:runCatching{java.time.Duration.parse(raw).seconds.toDouble()}.getOrNull()?:raw.split(":").takeIf{it.size in 2..3&&it.all{v->v.toIntOrNull()!=null}}?.fold(0.0){a,b->a*60+b.toInt()}?:0.0
        if(seconds.isFinite()&&seconds>0)return nexoVodTime(seconds)
    }
    return "--:--"
}
@Composable private fun V29VodPlaylist(u:TvUnits,playlist:List<JSONObject>,current:Int,open:Boolean,prefs:android.content.SharedPreferences,entry:FocusRequester,onSelect:(Int)->Unit){
    // Clipping ensures even the animated popup never overlaps the red timeline.
    Box(u.at(1210,195,605,675).clipToBounds()){
        AnimatedVisibility(open,modifier=Modifier.fillMaxSize(),enter=fadeIn(tween(160))+androidx.compose.animation.slideInVertically(tween(210,easing=FastOutSlowInEasing)){it/10},exit=fadeOut(tween(150))+androidx.compose.animation.slideOutVertically(tween(190)){it/10}){
            val scroll=androidx.compose.foundation.lazy.rememberLazyListState(initialFirstVisibleItemIndex=current.coerceIn(0,(playlist.size-1).coerceAtLeast(0)))
            LaunchedEffect(open,current){if(open&&current in playlist.indices){scroll.scrollToItem(current);withFrameNanos{};withFrameNanos{};runCatching{entry.requestFocus()}}}
            Column(Modifier.fillMaxSize().background(Color(0xFF1D1D20),u.round(26)).padding(u.space(20)),verticalArrangement=Arrangement.spacedBy(u.space(10))){
                Copy("Lista de vídeos",u,29,400)
                androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxWidth().weight(1f),state=scroll,verticalArrangement=Arrangement.spacedBy(u.space(7)),contentPadding=PaddingValues(u.space(7))){
                    items(playlist.size,key={it}){index->
                        val row=playlist[index];var focused by remember{mutableStateOf(false)}
                        val currentRow=index==current
                        val image=remember(row){safeImage(row.str("capa").ifBlank{row.str("thumbnail")}).let{it?:row.str("videoId").takeIf{v->v.matches(Regex("[A-Za-z0-9_-]{11}"))}?.let{v->"https://i.ytimg.com/vi/$v/mqdefault.jpg"}}}
                        val duration=remember(row,open){v29PlaylistDuration(row,prefs)}
                        Row(Modifier.fillMaxWidth().then(if(currentRow)Modifier.focusRequester(entry)else Modifier).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=open}.padding(u.space(5)).r27FocusRing(u,focused,22).clip(u.round(22)).background(if(currentRow)Color(0xFF3C3031)else Color(0xFF2B2B2E)).clickable(enabled=open,interactionSource=remember{androidx.compose.foundation.interaction.MutableInteractionSource()},indication=null){onSelect(index)}.padding(u.space(9)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(13))){
                            Box(Modifier.size(u.space(75)).clip(u.round(20)).background(Color(0xFF3A3A3D)),contentAlignment=Alignment.Center){if(image!=null)AsyncImage(image,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)else Copy("♪",u,26,400)}
                            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(3))){Copy(row.str("title"),u,23,600,lines=1);Copy(row.str("artista").ifBlank{row.str("artist")},u,19,300,color=Color.White.copy(alpha=.76f),lines=1)}
                            if(currentRow)Copy("▶",u,18,500,color=nexoStationAccent())
                            Copy(duration,u,19,400,color=Color.White.copy(alpha=.80f),lines=1)
                        }
                    }
                }
            }
        }
    }
}

// NEXO_LOCAL_V29_20261203

// NEXO_LOCAL_V30_20261203

// NEXO_LOCAL_V31_20261203

// NEXO_LOCAL_V32_20261203

@Composable private fun V33VodClockBadge(u:TvUnits,modifier:Modifier,weather:JSONObject?){
    var now by remember{mutableStateOf(LocalTime.now(brasilia))}
    LaunchedEffect(Unit){while(true){delay(60000L-System.currentTimeMillis()%60000L);now=LocalTime.now(brasilia)}}
    val temp=(weather?.opt("temperature_2m") as? Number)?.toDouble()
    val code=(weather?.opt("weather_code") as? Number)?.toInt()?:-1
    Row(modifier.background(glass,CircleShape).border(u.space(1),Color.White.copy(alpha=.17f),CircleShape),horizontalArrangement=Arrangement.Center,verticalAlignment=Alignment.CenterVertically){
        R25Digits(u,now.format(DateTimeFormatter.ofPattern("HH:mm")),29,now.toSecondOfDay().toLong(),clock=true)
        Spacer(Modifier.width(u.space(12)));Copy("|",u,22,400,color=Color.White.copy(alpha=.55f));Spacer(Modifier.width(u.space(12)))
        V33VodWeatherIcon(code,Modifier.size(u.space(34)),isDay=weather?.optInt("is_day",1)!=0)
        Spacer(Modifier.width(u.space(8)));R25Digits(u,temp?.let{kotlin.math.round(it).toInt().toString()+"°"}?:"--°",28,temp?.let{kotlin.math.round(it).toLong()})
    }
}
@Composable private fun V33VodWeatherIcon(code:Int,modifier:Modifier,isDay:Boolean=true){
    val phase=0f
    Canvas(modifier){
        val d=minOf(size.width,size.height)
        if(d<=0f)return@Canvas
        val ox=(size.width-d)/2
        val oy=(size.height-d)/2
        fun p(x:Float,y:Float)=Offset(ox+d*x,oy+d*y)
        val stroke=Stroke(d*.065f,cap=StrokeCap.Round,join=androidx.compose.ui.graphics.StrokeJoin.Round)
        fun line(a:Offset,b:Offset)=drawLine(Color.White,a,b,d*.065f,StrokeCap.Round)
        fun sun(x:Float,y:Float,r:Float){
            val center=p(x,y)
            if(isDay){
                drawCircle(Color.White,d*r,center,style=stroke)
                rotate(phase*45f,center){repeat(8){i->val angle=i*PI/4;val vx=cos(angle).toFloat();val vy=sin(angle).toFloat();line(p(x+vx*(r+.065f),y+vy*(r+.065f)),p(x+vx*(r+.14f),y+vy*(r+.14f)))}}
            }else{
                val moon=Path().apply{moveTo(p(x+.02f,y-r).x,p(x+.02f,y-r).y);cubicTo(p(x-r*1.5f,y-r*.7f).x,p(x-r*1.5f,y-r*.7f).y,p(x-r*1.25f,y+r*1.35f).x,p(x-r*1.25f,y+r*1.35f).y,p(x+r,y+r*.55f).x,p(x+r,y+r*.55f).y);cubicTo(p(x-r*.15f,y+r*.6f).x,p(x-r*.15f,y+r*.6f).y,p(x-r*.5f,y-r*.25f).x,p(x-r*.5f,y-r*.25f).y,p(x+.02f,y-r).x,p(x+.02f,y-r).y);close()}
                drawPath(moon,Color.White)
            }
        }
        fun cloud(y:Float=0f){
            val outline=Path().apply{
                fun move(x:Float,v:Float){val q=p(x,v+y);moveTo(q.x,q.y)}
                fun curve(a:Float,b:Float,c:Float,e:Float,g:Float,h:Float){val q=p(a,b+y);val r=p(c,e+y);val s=p(g,h+y);cubicTo(q.x,q.y,r.x,r.y,s.x,s.y)}
                move(.27f,.73f)
                curve(.03f,.73f,.04f,.43f,.26f,.40f)
                curve(.31f,.12f,.65f,.12f,.72f,.37f)
                curve(.99f,.33f,1f,.73f,.75f,.73f)
                val q=p(.27f,.73f+y);lineTo(q.x,q.y);close()
            }
            drawPath(outline,Color.White,style=stroke)
        }
        when{
            code in 0..1->sun(.5f,.5f,.22f)
            code==2->{sun(.67f,.30f,.12f);cloud(.06f)}
            code==45||code==48->{cloud(-.10f);repeat(2){i->val shift=sin((phase*2*PI+i).toDouble()).toFloat()*.04f;line(p(.19f+shift,.75f+i*.13f),p(.81f+shift,.75f+i*.13f))}}
            code in 71..77||code in 85..86->{cloud(-.12f);repeat(3){i->val x=.26f+i*.24f;val y=.76f+((phase+i*.3f)%1f)*.10f;drawCircle(Color.White,d*.038f,p(x,y))}}
            code>=95->{cloud(-.12f);val bolt=Path().apply{val a=p(.52f,.66f);moveTo(a.x,a.y);val b=p(.38f,.83f);lineTo(b.x,b.y);val c=p(.54f,.83f);lineTo(c.x,c.y);val e=p(.47f,.98f);lineTo(e.x,e.y)};drawPath(bolt,Color.White.copy(alpha=.72f+.28f*sin(phase*PI).toFloat()),style=stroke)}
            code in 51..67||code in 80..82->{cloud(-.12f);repeat(3){i->val x=.29f+i*.23f;val y=.70f+((phase+i*.25f)%1f)*.13f;line(p(x,y),p(x-.065f,y+.10f))}}
            else->cloud()
        }
    }
}


// NEXO_LOCAL_V33_20261203

// NEXO_POSITIVA_RODADA_07_20261209

// NEXO_POSITIVA_RODADA_08

// NEXO_POSITIVA_RODADA_09

// NEXO_POSITIVA_RODADA_10A

// NEXO_POSITIVA_RODADA_10B

private fun positivaCollab(name:String):Boolean = name.contains('/') || Regex("(?i)\\b(feat\\.?|featuring|part\\.?|with)\\s|\\s[xX]\\s").containsMatchIn(name)
private suspend fun positivaValidPhoto(context:android.content.Context,url:String):Boolean {
    if(url.contains("placeholder",true)||url.contains("default",true)||url.contains("no-image",true)||url.contains("no_image",true))return false
    val host=runCatching{android.net.Uri.parse(url).host.orEmpty().lowercase()}.getOrDefault("")
    if(listOf("meme","parody","parodia","gato","catface","ai-generated","midjourney").any{url.contains(it,true)})return false
    if(!R20BackgroundPolicy.isOverride(url)&&!listOf("dzcdn.net","deezer.com","fanart.tv","wikimedia.org").any{host==it||host.endsWith("."+it)})return false
    val request=coil.request.ImageRequest.Builder(context).data(url).size(64,64).allowHardware(false).build()
    val result=coil.Coil.imageLoader(context).execute(request) as? coil.request.SuccessResult?:return false
    val bmp=(result.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap?:return false
    return withContext(Dispatchers.Default){
        var colorful=0;var light=0;var dark=0
        for(y in 0..7)for(x in 0..7){val c=bmp.getPixel((bmp.width-1)*x/7,(bmp.height-1)*y/7);val r=android.graphics.Color.red(c);val g=android.graphics.Color.green(c);val b=android.graphics.Color.blue(c);if(maxOf(r,g,b)-minOf(r,g,b)>14)colorful++;val v=(r+g+b)/3;if(v>215)light++;if(v<55)dark++}
        colorful>=3 || (light>=4&&dark>=4)
    }
}

// NEXO_POSITIVA_RODADA_11

// NEXO_POSITIVA_RODADA_12

private fun positivaMaskedPhoto13(source:android.graphics.Bitmap):android.graphics.Bitmap {
    val width=1280;val height=720
    val out=android.graphics.Bitmap.createBitmap(width,height,android.graphics.Bitmap.Config.ARGB_8888)
    val canvas=android.graphics.Canvas(out)
    val scale=maxOf(width.toFloat()/source.width,height.toFloat()/source.height)
    val w=source.width*scale;val h=source.height*scale
    val paint=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG or android.graphics.Paint.FILTER_BITMAP_FLAG)
    canvas.drawBitmap(source,null,android.graphics.RectF(width-w,(height-h)/2,width.toFloat(),(height+h)/2),paint)
    paint.shader=android.graphics.LinearGradient(0f,0f,width.toFloat(),0f,intArrayOf(0x00000000,0x00000000,0xFF000000.toInt(),0xFF000000.toInt()),floatArrayOf(0f,.16f,.58f,1f),android.graphics.Shader.TileMode.CLAMP)
    paint.xfermode=android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.DST_IN)
    canvas.drawRect(0f,0f,width.toFloat(),height.toFloat(),paint)
    return out
}

// NEXO_POSITIVA_RODADA_13

// NEXO_POSITIVA_RODADA_14

@Composable private fun NexoPresenterName15(u:TvUnits,name:String,font:Int){
    Box(Modifier.height(u.space(font+10)).clipToBounds()){
        AnimatedContent(targetState=name,transitionSpec={(slideInVertically(tween(650,easing=FastOutSlowInEasing)){it}+fadeIn(tween(450))) togetherWith (slideOutVertically(tween(650,easing=FastOutSlowInEasing)){-it}+fadeOut(tween(450)))},label="presenterName15"){value->Copy(value,u,font,400)}
    }
}

// NEXO_POSITIVA_RODADA_15

internal fun nativeWeatherAlert16(weather:JSONObject?):String {
    val code=weather?.optInt("weather_code",-1)?:-1
    val temp=weather?.optDouble("temperature_2m",Double.NaN)?:Double.NaN
    val humidity=weather?.optDouble("relative_humidity_2m",Double.NaN)?:Double.NaN
    return when{code in 95..99->"Alerta de tempestade. Proteja-se. Procure abrigo.";temp>=38.0->"Cuidado com calor extremo. Proteja-se e hidrate-se.";humidity<25.0->"Hidrate-se e cuide-se. Umidade abaixo de 25%.";else->""}
}

@Composable private fun R17PresenterOutline(u:TvUnits,name:String,modifier:Modifier){
    val first=name.trim().substringBefore(' ').uppercase()
    val motion=rememberInfiniteTransition(label="r20PresenterMarquee")
    val phase=motion.animateFloat(0f,1f,infiniteRepeatable(tween(24000,easing=LinearEasing)),label="r20PresenterPhase")
    Box(modifier.clipToBounds().drawWithCache {
        val paint=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply{color=android.graphics.Color.WHITE;style=android.graphics.Paint.Style.STROKE;strokeWidth=(size.height*.0015f).coerceAtLeast(1f);strokeJoin=android.graphics.Paint.Join.ROUND;typeface=android.graphics.Typeface.create("sans-serif-black",android.graphics.Typeface.BOLD);textSize=size.height*.56f;textAlign=android.graphics.Paint.Align.LEFT}
        val baseline=size.height*.12f-(paint.ascent()+paint.descent())/2f
        val glyph=android.graphics.Path();paint.getTextPath(first,0,first.length,0f,baseline,glyph)
        val outline=android.graphics.Path();if(!outline.op(glyph,glyph,android.graphics.Path.Op.UNION))outline.set(glyph)
        val bounds=android.graphics.RectF();outline.computeBounds(bounds,true)
        val period=maxOf(bounds.width()+size.width*.14f,size.width*.55f,1f)
        onDrawBehind {
            val canvas=drawContext.canvas.nativeCanvas
            val offset=phase.value*period
            for(i in -1..(kotlin.math.ceil(size.width/period).toInt()+1)){
                canvas.save();canvas.translate(i*period-offset-bounds.left,0f);canvas.drawPath(outline,paint);canvas.restore()
            }
        }
    })
}
@Composable private fun R17PresenterSeal(u:TvUnits,presenter:JSONObject?,modifier:Modifier){
    val name=presenter.str("nome")
    val social=listOf("instagram","rede_social","social","instagram_url","redes_sociais").map{presenter.str(it)}.firstOrNull{it.isNotBlank()}.orEmpty()
    var alternate by remember(name,social){mutableStateOf(false)}
    LaunchedEffect(name,social){if(social.isNotBlank())while(true){delay(3500L);alternate=!alternate}}
    Box(modifier,contentAlignment=Alignment.Center){Box(Modifier.border(u.space(2),Color.White,CircleShape).padding(horizontal=u.space(32),vertical=u.space(12)),contentAlignment=Alignment.Center){Box(Modifier.height(u.space(40)).clipToBounds(),contentAlignment=Alignment.Center){AnimatedContent(targetState=if(alternate)social else name,transitionSpec={(slideInVertically(tween(450,easing=FastOutSlowInEasing)){it}+fadeIn(tween(400))) togetherWith (slideOutVertically(tween(450,easing=FastOutSlowInEasing)){-it}+fadeOut(tween(350)))},label="r18PresenterSeal"){Copy(it,u,28,500)}}}}
}

// R18: independent weather cadence, shared by the three screens.
@Composable private fun R18WeatherAlert(condition:String):String {
    var visible by remember{mutableStateOf("")}
    LaunchedEffect(condition){
        visible=""
        if(condition.isNotBlank())while(true){visible=condition;delay(15_000L);visible="";delay(285_000L)}
    }
    return visible.takeIf{it==condition}.orEmpty()
}
@Composable internal fun R18ProfileBackdrop(accent:Color){
    val context=androidx.compose.ui.platform.LocalContext.current
    val images by produceState<Pair<androidx.compose.ui.graphics.ImageBitmap,androidx.compose.ui.graphics.ImageBitmap>?>(null,context){
        value=withContext(Dispatchers.IO){
            runCatching{
                val bg=context.assets.open("positiva_r18_bg_perfis.webp").use{android.graphics.BitmapFactory.decodeStream(it)}
                val badge=context.assets.open("positiva_r18_selo_show.webp").use{android.graphics.BitmapFactory.decodeStream(it)}
                if(bg!=null&&badge!=null)bg.asImageBitmap() to badge.asImageBitmap() else null
            }.getOrNull()
        }
    }
    val opacity=remember{Animatable(0f)}
    val zoom=remember{Animatable(1f)}
    val seal=remember{Animatable(0f)}
    val available=remember{Animatable(0f)}
    LaunchedEffect(images){opacity.animateTo(1f,tween(1000,easing=FastOutSlowInEasing));seal.animateTo(1f,tween(850,easing=FastOutSlowInEasing));available.animateTo(1f,tween(550,easing=FastOutSlowInEasing))}
    LaunchedEffect(images){while(true){zoom.animateTo(1.055f,tween(16000,easing=FastOutSlowInEasing));zoom.animateTo(1f,tween(16000,easing=FastOutSlowInEasing))}}
    if(images==null)Box(Modifier.fillMaxSize().graphicsLayer{alpha=opacity.value;scaleX=zoom.value;scaleY=zoom.value}.background(Brush.linearGradient(listOf(Color.Black,Color.Black,androidx.compose.ui.graphics.lerp(Color.Black,accent,.28f)))))
    images?.let{(bg,badge)->
        androidx.compose.foundation.Image(bitmap=bg,contentDescription=null,modifier=Modifier.fillMaxSize().graphicsLayer{alpha=opacity.value;scaleX=zoom.value;scaleY=zoom.value},contentScale=ContentScale.Crop)
        androidx.compose.foundation.Image(bitmap=badge,contentDescription=null,modifier=Modifier.fillMaxSize().graphicsLayer{alpha=seal.value;translationY=-(1f-seal.value)*size.height*.025f},contentScale=ContentScale.Fit)
        BoxWithConstraints(Modifier.fillMaxSize()){
            val w=maxWidth;val h=maxHeight
            Box(Modifier.offset(x=w*(1211f/1920f),y=h*.855f).width(w*.28f).height(h*.045f),contentAlignment=Alignment.CenterStart){
                Box(Modifier.wrapContentWidth().fillMaxHeight().graphicsLayer{alpha=available.value;translationY=-(1f-available.value)*size.height*.6f}.border(1.dp,Color.White,CircleShape).padding(horizontal=h*.018f),contentAlignment=Alignment.Center){
                    Text("disponível on demand",color=Color.White,fontSize=with(androidx.compose.ui.platform.LocalDensity.current){(h*.022f).toSp()},maxLines=1)
                }
            }
        }
    }
}

// R20: inline upcoming schedule, shared by audio and video.
private data class R20ProgramSlot(val day:LocalDate,val start:Int,val program:JSONObject)
@Composable private fun R20UpcomingPrograms(u:TvUnits,payload:JSONObject?,current:JSONObject?,onClose:()->Unit){
    val now=java.time.ZonedDateTime.now(brasilia)
    val rows=remember(payload,now.toLocalDate(),now.hour,now.minute){
        (0..6).flatMap{offset->val day=now.toLocalDate().plusDays(offset.toLong());payload.rows("programas").filter{it.optBoolean("ativo",true)&&occurs(it,day)}.mapNotNull{p->minute(p.str("horario_inicio"))?.let{R20ProgramSlot(day,it,p)}}}
            .filter{it.day>now.toLocalDate()||it.start>now.hour*60+now.minute}
            .sortedWith(compareBy<R20ProgramSlot>{it.day}.thenBy{it.start}.thenByDescending{it.program.optBoolean("variavel")})
            .distinctBy{it.day to it.start}
    }
    val people=remember(payload){payload.rows("apresentadores").associateBy{it.str("id")}}
    val focus=remember{FocusRequester()}
    val list=androidx.compose.foundation.lazy.rememberLazyListState()
    var selected by remember{mutableIntStateOf(0)}
    var focused by remember{mutableStateOf(false)}
    val index=selected.coerceIn(0,(rows.size-1).coerceAtLeast(0))
    LaunchedEffect(rows.isEmpty()){
        repeat(6){withFrameNanos{};if(runCatching{focus.requestFocus()}.isSuccess)return@LaunchedEffect;delay(50L)}
    }
    LaunchedEffect(index,rows.size){if(rows.isNotEmpty()){if(list.firstVisibleItemIndex!=index||list.firstVisibleItemScrollOffset!=0)list.animateScrollToItem(index,0)}}
    BoxWithConstraints(Modifier.fillMaxSize().clipToBounds().focusRequester(focus).onFocusChanged{focused=it.isFocused}.focusProperties{left=FocusRequester.Cancel;right=FocusRequester.Cancel;up=FocusRequester.Cancel;down=FocusRequester.Cancel}.onPreviewKeyEvent{e->
        when(e.key){
            Key.DirectionLeft,Key.DirectionRight->{if(e.type==KeyEventType.KeyDown){val delta=if(e.key==Key.DirectionRight)1 else -1;if(delta<0&&index==0)onClose() else selected=r21ScheduleIndex(index,delta,rows.size)};true}
            else->false
        }
    }.focusable(),contentAlignment=Alignment.CenterStart){
        if(rows.isEmpty())Copy("Nenhum próximo programa cadastrado",u,22,500)
        else LazyRow(Modifier.fillMaxSize(),state=list,userScrollEnabled=false,horizontalArrangement=Arrangement.spacedBy(u.space(16)),contentPadding=PaddingValues(start=u.space(8),end=(maxWidth-u.space(338)).coerceAtLeast(0.dp))){
            items(rows.size){i->val slot=rows[i];val p=slot.program
                val host=p.strings("apresentadores_ids").ifEmpty{listOf(p.str("apresentador_id"))}.mapNotNull{people[it]?.str("nome")?.takeIf{n->n.isNotBlank()}}.joinToString(" · ").ifBlank{p.str("apresentador")}
                Column(Modifier.width(u.space(330)).height(u.space(130)).r27FocusRing(u,i==index&&focused,18).clip(u.round(18)).background(Color(0xFF343438)).padding(horizontal=u.space(14),vertical=u.space(9)),verticalArrangement=Arrangement.spacedBy(u.space(3))){
                    Copy((if(slot.day!=now.toLocalDate())days[slot.day.dayOfWeek.value-1].take(3)+" · " else "")+labelMinute(slot.start),u,20,500,color=Color.White.copy(alpha=.82f));Copy(p.str("nome"),u,25,700,lines=2);Copy(host,u,18,400,lines=1,color=Color.White.copy(alpha=.86f))
                }
            }
        }
    }
}
