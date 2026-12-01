package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.ui.zIndex
import androidx.compose.ui.draw.clipToBounds
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.ui.graphics.graphicsLayer
import kotlinx.coroutines.delay
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.clickable
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import org.json.JSONObject
internal fun mosaicDirectStream(url:String):Boolean = url.startsWith("https://",true)&&!url.contains("youtu",true)
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable internal fun NativeMosaic(channels:List<StationChannel>,payload:JSONObject?,foreground:Boolean,onExit:()->Unit,onSelect:(StationChannel)->Unit,weather:JSONObject?=null,avatar:Any=R.drawable.visitor_avatar,onProfile:()->Unit=onExit,onHome:()->Unit=onExit,onAudio:()->Unit=onExit,onInteraction:()->Unit=onExit,onSchedule:()->Unit=onExit,onCep:()->Unit=onExit,modal:Boolean=false,interactionOpen:Boolean=false){
    // NEXO_MOSAICO_V6: o modo tela cheia conserva os players e as superficies.
    val context=LocalContext.current
    val ids=channels.map{it.id+"|"+it.url}
    var full by remember(ids){mutableIntStateOf(-1)}
    var audioIndex by remember(ids){mutableIntStateOf(0)}
    var paused by remember(ids){mutableStateOf(false)}
    var trayOpen by remember(ids){mutableStateOf(true)}
    val playFocus=remember{FocusRequester()}
    val backFocus=remember{FocusRequester()}
    val upFocus=remember{FocusRequester()}
    val downFocus=remember{FocusRequester()}
    val scheduleFocus=remember{FocusRequester()}
    val sparkFocus=remember{FocusRequester()}
    val tileFocus=remember(ids){channels.map{FocusRequester()}}
    val cardFocus=remember(ids){List(channels.size+1){FocusRequester()}}
    var nexoV8Input by remember(ids){mutableIntStateOf(0)}
    val errors=remember(ids){mutableStateMapOf<String,String>()}
    val colors=payload?.optJSONObject("playerColors")
    val accent=runCatching{Color(android.graphics.Color.parseColor(colors.str("dominantColor").ifBlank{colors.str("homeAccent")}))}.getOrElse{if(BuildConfig.STATION_SLUG=="positivafm")Color(0xFFF20D0F)else Color(0xFF343434)}
    val memory=remember{context.getSystemService(android.content.Context.ACTIVITY_SERVICE) as android.app.ActivityManager}
    val limit=if(memory.isLowRamDevice||memory.memoryClass<192)2 else 4
    val activeIndices=channels.indices.filter{mosaicDirectStream(channels[it].url)}.take(limit).toSet()
    val players=remember(ids,activeIndices){
        channels.mapIndexed{i,ch->if(i !in activeIndices)null else ExoPlayer.Builder(context).setLoadControl(nativeLoadControl(context,true)).build().apply{
            setAudioAttributes(AudioAttributes.DEFAULT,false)
            volume=0f
            trackSelectionParameters=trackSelectionParameters.buildUpon().setMaxVideoSize(if(memory.isLowRamDevice||memory.memoryClass<192)960 else 1280,if(memory.isLowRamDevice||memory.memoryClass<192)540 else 720).setMaxVideoBitrate(if(memory.isLowRamDevice||memory.memoryClass<192)1400000 else 2500000).build()
            val item=MediaItem.Builder().setUri(ch.url)
            if(ch.url.contains(".m3u8",true))item.setMimeType(MimeTypes.APPLICATION_M3U8)
            setMediaItem(item.build());prepare();playWhenReady=foreground
        }}
    }
    DisposableEffect(players){onDispose{players.filterNotNull().forEach{it.release()}}}
    // Apenas alteramos volume/playWhenReady. Nunca setMediaItem, prepare, release ou onSelect na expansao.
    LaunchedEffect(audioIndex,full,players,foreground,paused){
        players.forEachIndexed{i,p->
            p?.volume=if(i==audioIndex&&foreground)1f else 0f
            p?.playWhenReady=foreground&&!paused&&(full<0||full==i)
        }
    }
    LaunchedEffect(players,foreground,paused,full){
        if(foreground&&!paused)while(true){
            delay(5000)
            players.forEachIndexed{i,p->if(p!=null&&(full<0||full==i)&&(p.playerError!=null||p.playbackState==androidx.media3.common.Player.STATE_ENDED||p.playbackState==androidx.media3.common.Player.STATE_IDLE)){p.prepare();p.play()}}
        }
    }
    val blocked=modal||!LocalControlsEnabled.current
    LaunchedEffect(trayOpen,full,nexoV8Input,blocked){if(trayOpen&&!blocked){delay(3000);trayOpen=false;runCatching{playFocus.requestFocus()}}}
    fun openTile(i:Int){if(i in channels.indices&&!blocked){audioIndex=i;full=i;trayOpen=true}}
    fun showMosaic(){full=-1;trayOpen=true}
    LaunchedEffect(blocked){if(!blocked){withFrameNanos{};runCatching{playFocus.requestFocus()}}}
    LaunchedEffect(full){if(full>=0&&!blocked){withFrameNanos{};runCatching{playFocus.requestFocus()}}}
    BackHandler(enabled=!blocked&&(full>=0||trayOpen)){
        if(trayOpen){trayOpen=false;runCatching{playFocus.requestFocus()}}else showMosaic()
    }
    TvViewport(Modifier.background(Color.Black)){u->
        val footerLift by androidx.compose.animation.core.animateDpAsState(u.space(if(trayOpen)145 else 0),tween(340,easing=FastOutSlowInEasing),label="mosaicFooter")
        val tileAreaShift by animateFloatAsState(if(trayOpen)1f else 0f,tween(340,easing=FastOutSlowInEasing),label="mosaicGridShift")
        Box(Modifier.fillMaxSize().onPreviewKeyEvent{event->if(event.type==KeyEventType.KeyDown)nexoV8Input++;false}.clipToBounds().background(Brush.linearGradient(listOf(accent,androidx.compose.ui.graphics.lerp(accent,Color.Black,.55f),Color(0xFF111114))))){
            val columns=if(channels.size<=2)channels.size.coerceAtLeast(1) else kotlin.math.ceil(kotlin.math.sqrt(channels.size.toDouble())).toInt()
            val rows=((channels.size+columns-1)/columns).coerceAtLeast(1)
            val width=minOf(820f,(1720f-(columns-1)*24f)/columns,(690f/rows-42f)*16f/9f).coerceAtLeast(110f)
            val height=width*9f/16f
            val gridHeight=rows*(height+50f)+(rows-1)*20f
            channels.forEachIndexed{i,ch->key(ch.id,ch.url){
                val row=i/columns;val col=i%columns
                val count=minOf(columns,channels.size-row*columns)
                val x=(1920f-(count*width+(count-1)*24f))/2f+col*(width+24f)
                val y=(1080f-gridHeight)/2f+row*(height+70f)-60f*tileAreaShift
                val p=players[i]
                val expansion by animateFloatAsState(if(full==i)1f else 0f,tween(650,easing=FastOutSlowInEasing),label="mosaicExpand$i")
                val visibility by animateFloatAsState(if(full<0||full==i)1f else 0f,tween(400),label="mosaicOther$i")
                val showTile=full<0&&!blocked
                var focused by remember{mutableStateOf(false)}
                // A mesma instancia da superficie de reproducao permanece nesta chave durante a expansao.
                Box(u.at(x*(1f-expansion),y*(1f-expansion),width+(1920f-width)*expansion,height+(1080f-height)*expansion)
                    .zIndex(if(full==i)3f else 1f).graphicsLayer{alpha=visibility}
                    .clip(u.round(18f*(1f-expansion))).background(Color.Black),contentAlignment=Alignment.Center){
                    if(p!=null)AndroidView(factory={ctx->(android.view.LayoutInflater.from(ctx).inflate(R.layout.smart_break_player,null) as PlayerView).apply{useController=false;resizeMode=androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM;player=p;isFocusable=false;isFocusableInTouchMode=false;descendantFocusability=android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS}},modifier=Modifier.fillMaxSize(),onRelease={it.player=null},update={if(it.player!==p)it.player=p})
                    else if(youtubeVideoId(ch.url)!=null)NativeYoutubeEmbed(requireNotNull(youtubeVideoId(ch.url)),Modifier.fillMaxSize(),foreground&&!paused&&(full<0||full==i),i!=audioIndex,{}, {err->if(err.isNullOrBlank())errors.remove(ch.id)else errors[ch.id]=err})
                    else {Artwork(safeImage(ch.coverUrl),Modifier.fillMaxSize(),scale=androidx.compose.ui.layout.ContentScale.Crop);Copy("Canal offline",u,25,600,align=TextAlign.Center)}

                    if(errors.containsKey(ch.id)){
                        Artwork(if(BuildConfig.STATION_SLUG=="positivafm"&&i==1)R.drawable.positiva_channel_two else safeImage(ch.coverUrl),Modifier.fillMaxSize(),scale=androidx.compose.ui.layout.ContentScale.Crop)
                        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.48f)))
                        NexoV8OfflineMessage(u,if(full==i)36 else 22)
                    }
                }
                if(expansion<.99f&&visibility>.01f){
                    Box(u.at(x,y,width,height).zIndex(4f).graphicsLayer{alpha=(1f-expansion)*visibility}
                        .focusRequester(tileFocus[i]).onFocusChanged{focused=it.isFocused}
                        .focusProperties{canFocus=showTile;down=playFocus;up=FocusRequester.Cancel;left=tileFocus.getOrElse(i-1){FocusRequester.Cancel};right=tileFocus.getOrElse(i+1){FocusRequester.Cancel}}
                        .drawBehind{if(focused&&showTile){val g=u.space(5).toPx();drawRoundRect(Color.White,Offset(-g,-g),Size(size.width+2*g,size.height+2*g),CornerRadius(u.space(23).toPx()),style=Stroke(u.space(2.5f).toPx()))}}
                        .clickable(interactionSource=remember{androidx.compose.foundation.interaction.MutableInteractionSource()},indication=null,enabled=showTile){openTile(i)})
                    Box(u.at(x,y+height+12f,width,38).zIndex(4f).graphicsLayer{alpha=(1f-expansion)*visibility},contentAlignment=Alignment.Center){
                        Box(Modifier.background(glass,u.round(12)).padding(horizontal=u.space(20),vertical=u.space(7))){Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(9))){Copy(ch.name,u,20,500,align=TextAlign.Center);if(audioIndex==i&&!paused&&!errors.containsKey(ch.id))NexoV8Speaker(u)}}
                    }
                }
            }}
            if(full>=0)Box(Modifier.fillMaxSize().zIndex(5f).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha=.65f),Color.Transparent,Color.Transparent,Color.Black.copy(alpha=.78f)))))
            Box(Modifier.fillMaxSize().zIndex(6f)){
                val waitingIndex=if(full>=0)full else audioIndex
                val waitingPlayer=players.getOrNull(waitingIndex)
                val waiting=NexoV9PlayerWaiting(waitingPlayer)
                NexoV9StreamingIndicator(u,!paused&&waiting,u.at(24,1000,54,54))
                val label=if(full<0)"Mosaico" else if(channels.getOrNull(full)?.name?.let{it.contains("cast",true)||it.contains("podcast",true)}==true||full==1)"Vídeo - Podcast" else "Vídeo"
                WatchHeader(u,payload?.optJSONObject("empresa").str("logo").ifBlank{payload?.optJSONObject("empresa").str("logo_url")},BuildConfig.STATION_NAME,Screen.VIDEO,accent,weather,1f,!blocked,avatar,onProfile,onCep,channelLabel=label,offline=full>=0&&channels.getOrNull(full)?.id?.let{errors.containsKey(it)}==true)
                val topTile=tileFocus.getOrNull(audioIndex)?:playFocus
                val firstCard=cardFocus.firstOrNull()?:playFocus
                NexoV7ChannelButton(u,"back",Modifier.offset(y=-footerLift).focusRequester(backFocus).focusProperties{right=playFocus},icon="left",enabled=!blocked){if(full>=0)showMosaic()else onHome()}
                NexoV7ChannelButton(u,"play",Modifier.offset(y=-footerLift).focusRequester(playFocus).focusProperties{left=backFocus;up=upFocus;down=downFocus;right=scheduleFocus},icon=if(paused)"play" else "pause",enabled=!blocked){paused=!paused}
                NexoV7ChannelButton(u,"up",Modifier.offset(y=-footerLift).focusRequester(upFocus).focusProperties{down=playFocus;up=if(full<0)topTile else FocusRequester.Cancel;right=scheduleFocus},icon="up",enabled=!blocked){if(trayOpen){trayOpen=false;runCatching{playFocus.requestFocus()}}else if(full>=0)showMosaic()else runCatching{topTile.requestFocus()}}
                NexoV7ChannelButton(u,"down",Modifier.offset(y=-footerLift).focusRequester(downFocus).focusProperties{up=playFocus;down=if(trayOpen)firstCard else FocusRequester.Cancel;right=scheduleFocus},icon="down",enabled=!blocked){trayOpen=true}
                LaunchedEffect(trayOpen){if(trayOpen&&!blocked){withFrameNanos{};runCatching{firstCard.requestFocus()}}}
                NexoV7ChannelButton(u,"schedule",Modifier.offset(y=-footerLift).focusRequester(scheduleFocus).focusProperties{left=playFocus;right=sparkFocus;down=if(trayOpen)firstCard else FocusRequester.Cancel},icon="calendar",enabled=!blocked){onSchedule()}
                if(!interactionOpen)NexoV7ChannelButton(u,"spark",Modifier.offset(y=-footerLift).focusRequester(sparkFocus).focusProperties{left=scheduleFocus;down=if(trayOpen)firstCard else FocusRequester.Cancel},icon="spark",enabled=!blocked){onInteraction()}
                val program=nativeCurrentProgram(payload)
                Row(u.nexoV7AgoraAt().offset(y=-footerLift),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(15))){Badge(u,"Agora",accent);Column{Copy(program.str("nome"),u,26,700);Copy(program.str("horario_inicio").take(5)+" – "+program.str("horario_fim").take(5),u,18)}}
                androidx.compose.animation.AnimatedVisibility(trayOpen,modifier=u.at(278,875,1440,175),enter=androidx.compose.animation.fadeIn(tween(340))+androidx.compose.animation.slideInVertically(tween(340)){it},exit=androidx.compose.animation.fadeOut(tween(280))+androidx.compose.animation.slideOutVertically(tween(280)){it}){
                    Row(horizontalArrangement=Arrangement.spacedBy(u.space(22))){
                        channels.forEachIndexed{i,ch->
                            var cardFocused by remember{mutableStateOf(false)}
                            val shape=u.round(18)
                            val image:Any?=if(BuildConfig.STATION_SLUG=="positivafm"&&i==0)R.drawable.positiva_channel_one else if(BuildConfig.STATION_SLUG=="positivafm"&&i==1)R.drawable.positiva_channel_two else safeImage(ch.coverUrl)
                            Box(Modifier.size(u.space(310),u.space(175)).focusRequester(cardFocus[i]).onFocusChanged{cardFocused=it.isFocused}.focusProperties{canFocus=trayOpen&&!blocked;up=playFocus;left=cardFocus.getOrElse(i-1){FocusRequester.Cancel};right=cardFocus.getOrElse(i+1){FocusRequester.Cancel}}.drawBehind{if(cardFocused){val g=u.space(5).toPx();drawRoundRect(Color.White,Offset(-g,-g),Size(size.width+g*2,size.height+g*2),CornerRadius(u.space(22).toPx()),style=Stroke(u.space(3).toPx()))}}.clip(shape).background(glass).clickable(enabled=trayOpen&&!blocked){openTile(i)},contentAlignment=Alignment.Center){
                                if(image!=null)Artwork(image,Modifier.fillMaxSize(),scale=androidx.compose.ui.layout.ContentScale.Fit)else Copy(ch.name,u,24,600,align=TextAlign.Center)
                                if(full==i)Box(Modifier.align(Alignment.TopEnd).padding(u.space(24)).background(Color(0xFFF20D0F),u.round(9)).padding(horizontal=u.space(10),vertical=u.space(4))){Copy("no ar",u,18,700)}
                            }
                        }
                        var mosaicCardFocused by remember{mutableStateOf(false)}
                        Box(Modifier.size(u.space(310),u.space(175)).focusRequester(cardFocus.last()).onFocusChanged{mosaicCardFocused=it.isFocused}.focusProperties{canFocus=trayOpen&&!blocked;up=playFocus;left=cardFocus.getOrElse(channels.size-1){playFocus};right=FocusRequester.Cancel}.drawBehind{if(mosaicCardFocused){val g=u.space(5).toPx();drawRoundRect(Color.White,Offset(-g,-g),Size(size.width+g*2,size.height+g*2),CornerRadius(u.space(22).toPx()),style=Stroke(u.space(3).toPx()))}}.clip(u.round(18)).background(glass).clickable(enabled=trayOpen&&!blocked){showMosaic()},contentAlignment=Alignment.Center){
                            Row(Modifier.background(Color(0xFF26262A),u.round(18)).padding(u.space(18)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(12))){NexoV8MosaicIcon(u);Copy("Mosaico",u,26,700)}
                            if(full<0)Box(Modifier.align(Alignment.TopEnd).padding(u.space(24)).background(Color(0xFFF20D0F),u.round(9)).padding(horizontal=u.space(10),vertical=u.space(4))){Copy("no ar",u,18,700)}
                        }

                    }
                }
            }
        }
    }
}


// NEXO_HOME_P2_V1

// NEXO_NAV_COMPACT_V4

// NEXO_V5_VISUAL

// NEXO_V7_FOUR

// NEXO_V8_GUEST_CHANNELS

// NEXO_V9_STABILITY
