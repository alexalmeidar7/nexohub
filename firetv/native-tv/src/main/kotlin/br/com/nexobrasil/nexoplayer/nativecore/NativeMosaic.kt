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
import androidx.compose.foundation.focusGroup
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
@Composable internal fun NativeMosaic(channels:List<StationChannel>,payload:JSONObject?,foreground:Boolean,onExit:()->Unit,onSelect:(StationChannel)->Unit,weather:JSONObject?=null,avatar:Any=R.drawable.visitor_avatar,onProfile:()->Unit=onExit,onHome:()->Unit=onExit,onAudio:()->Unit=onExit,onInteraction:()->Unit=onExit,onSchedule:()->Unit=onExit,onCep:()->Unit=onExit,modal:Boolean=false,interactionOpen:Boolean=false,sharedPlayer:ExoPlayer?=null,sharedChannelId:String?=null,pauseAdImage:String?=null,pauseProgram:JSONObject?=null,pausePresenter:JSONObject?=null){
    // NEXO_MOSAICO_V6: o modo tela cheia conserva os players e as superficies.
    val context=LocalContext.current
    val ids=channels.map{it.id+"|"+it.url}
    var full by remember(ids){mutableIntStateOf(-1)}
    var audioIndex by remember(ids){mutableIntStateOf(0)}
    var audioMuted by remember(ids){mutableStateOf(false)}
    var initialTileFocus by remember(ids){mutableStateOf(true)}
    var paused by remember(ids){mutableStateOf(false)}
    var trayOpen by remember(ids){mutableStateOf(false)}
    var controlsVisible by remember(ids){mutableStateOf(true)}
    val neutralFocus=remember{FocusRequester()}
    var secondaryReady by remember(ids){mutableStateOf(false)}
    val youtubeReady=remember(ids){mutableStateMapOf<String,Boolean>()}
    LaunchedEffect(ids){delay(2000L);secondaryReady=true}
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
    val accent=runCatching{Color(android.graphics.Color.parseColor(colors.str("dominantColor").ifBlank{colors.str("homeAccent")}))}.getOrElse{nexoStationAccent()}
    val memory=remember{context.getSystemService(android.content.Context.ACTIVITY_SERVICE) as android.app.ActivityManager}
    val limit=2 // bound concurrent native decoders on TV and emulator
    val activeIndices=channels.indices.filter{mosaicDirectStream(channels[it].url)}.take(limit).toSet()
    val players=remember(ids,sharedPlayer,sharedChannelId){
        channels.map{ch->sharedPlayer?.takeIf{ch.id==sharedChannelId&&mosaicDirectStream(ch.url)}}.toMutableStateList()
    }
    val v21HasYoutube=channels.any{youtubeVideoId(it.url)!=null}
    val youtubePreviewIndices=R30PerformanceRules.previewIndices(channels.indices.filter{youtubeVideoId(channels[it].url)!=null},limit)
    val v21TileWidth=if(v21HasYoutube)480 else 960
    val v21TileHeight=if(v21HasYoutube)270 else 540
    val v21TileBitrate=if(v21HasYoutube)650000 else 1400000
    val sharedTrackParams=remember(sharedPlayer){sharedPlayer?.trackSelectionParameters}
    DisposableEffect(players){onDispose{
        players.filterNotNull().filter{it!==sharedPlayer}.forEach{it.release()}
        if(sharedPlayer!=null&&sharedTrackParams!=null)sharedPlayer.trackSelectionParameters=sharedTrackParams
    }}
    LaunchedEffect(full,audioIndex,sharedPlayer,sharedTrackParams){
        if(sharedPlayer!=null&&sharedTrackParams!=null){
            sharedPlayer.trackSelectionParameters=if(full<0)sharedTrackParams.buildUpon().setMaxVideoSize(if(v21HasYoutube&&audioIndex==1)320 else v21TileWidth,if(v21HasYoutube&&audioIndex==1)180 else v21TileHeight).setMaxVideoBitrate(if(v21HasYoutube&&audioIndex==1)350000 else v21TileBitrate).build() else sharedTrackParams
        }
    }
    LaunchedEffect(players,activeIndices){
        // Mount the existing player first; initialize other decoders after the UI settles.
        withFrameNanos{}
        for(i in activeIndices.sortedBy{if(it==0)0 else 1}){
            if(players[i]!=null)continue
            if(i!=0||sharedPlayer!=null)delay(700L)
            val ch=channels[i]
            val extra=ExoPlayer.Builder(context,LevelingRenderers(context)).setLoadControl(nativeLoadControl(context,true)).build()
            try{
                extra.setAudioAttributes(AudioAttributes.DEFAULT,false);extra.volume=0f
                extra.trackSelectionParameters=extra.trackSelectionParameters.buildUpon().setMaxVideoSize(v21TileWidth,v21TileHeight).setMaxVideoBitrate(v21TileBitrate).build()
                val item=MediaItem.Builder().setUri(ch.url)
                if(ch.url.contains(".m3u8",true))item.setMimeType(MimeTypes.APPLICATION_M3U8)
                extra.setMediaItem(item.build());extra.prepare()
                players[i]=extra
            }catch(e:Exception){extra.release();errors[ch.id]="Canal indisponível"}
        }
    }
    // Apenas alteramos volume/playWhenReady. Nunca setMediaItem, prepare, release ou onSelect na expansao.
    LaunchedEffect(full,players.toList(),v21HasYoutube){
        players.forEachIndexed{i,p->if(p!=null&&p!==sharedPlayer){
            p.trackSelectionParameters=p.trackSelectionParameters.buildUpon().setMaxVideoSize(if(full==i)1280 else v21TileWidth,if(full==i)720 else v21TileHeight).setMaxVideoBitrate(if(full==i)2500000 else v21TileBitrate).build()
        }}
    }
    LaunchedEffect(audioIndex,audioMuted,full,players.toList(),foreground,paused){
        players.forEach{it?.volume=0f}
        players.forEachIndexed{i,p->
            if(p!=null&&i==audioIndex&&!audioMuted&&foreground){p.volume=0f}else p?.volume=0f
            p?.playWhenReady=foreground&&!paused&&(full<0||full==i)
        }
        if(!audioMuted&&foreground&&!paused){val selectedPlayer=players.getOrNull(audioIndex);if(selectedPlayer!=null){repeat(8){step->selectedPlayer.volume=(step+1)/8f;delay(35L)}}}
    }
    LaunchedEffect(players.toList(),foreground,paused,full){
        val retries=IntArray(channels.size);val retryAt=LongArray(channels.size)
        val lastPosition=LongArray(channels.size){-1L};val lastProgress=LongArray(channels.size)
        if(foreground&&!paused)while(true){
            delay(2000L)
            val now=android.os.SystemClock.elapsedRealtime()
            for(i in players.indices){
                val p=players[i]?:continue
                if((full>=0&&full!=i)||!p.playWhenReady){lastProgress[i]=now;continue}
                val position=p.currentPosition
                if(lastProgress[i]==0L||position!=lastPosition[i]){lastProgress[i]=now;lastPosition[i]=position;if(p.isPlaying)retries[i]=0}
                val fatal=p.playerError!=null||p.playbackState==androidx.media3.common.Player.STATE_ENDED||p.playbackState==androidx.media3.common.Player.STATE_IDLE
                if((fatal||now-lastProgress[i]>20000L)&&now>=retryAt[i]&&nativeNetworkAvailable(context)){
                    retries[i]=(retries[i]+1).coerceAtMost(5);retryAt[i]=now+(2000L shl retries[i]).coerceAtMost(60000L);lastProgress[i]=now
                    android.util.Log.w("NexoMosaic","recovery tile=$i attempt=${retries[i]}")
                    if(p.isCurrentMediaItemLive)p.seekToDefaultPosition()
                    if(fatal||!p.isCurrentMediaItemLive){if(!fatal)p.stop();p.prepare()}
                    p.playWhenReady=true
                    break // never restart both decoders at once
                }
            }
        }
    }
    val pauseAdVisible=paused&&pauseAdImage!=null&&foreground
    val blocked=modal||!LocalControlsEnabled.current||pauseAdVisible
    val v21PodcastFull=full>=0&&channels.getOrNull(full)?.let{youtubeVideoId(it.url)!=null||it.name.contains("cast",true)||it.name.contains("podcast",true)}==true
    LaunchedEffect(trayOpen,full,nexoV8Input,blocked,controlsVisible){if(trayOpen&&!blocked&&controlsVisible){delay(3000);trayOpen=false;runCatching{playFocus.requestFocus()}}}
    LaunchedEffect(nexoV8Input,blocked,controlsVisible,trayOpen){if(controlsVisible&&!blocked&&!trayOpen){delay(8000);controlsVisible=false}}
    var compactKey by remember(ids){mutableIntStateOf(0)}
    LaunchedEffect(full,controlsVisible,blocked){if(!blocked){withFrameNanos{};
        val target=if(controlsVisible&&NexoTvParity.enabled)playFocus else if(full<0&&(!controlsVisible||initialTileFocus))tileFocus.getOrNull(audioIndex) else if(controlsVisible)playFocus else neutralFocus
        if(controlsVisible&&initialTileFocus&&full<0)initialTileFocus=false
        target?.let{runCatching{it.requestFocus()}}
    }}
    fun openTile(i:Int){if(i in channels.indices&&!blocked){
        // The grid has a two-decoder budget. A registered third channel still opens normally.
        if(mosaicDirectStream(channels[i].url)&&i !in activeIndices&&players[i]==null){onSelect(channels[i]);return}
        audioIndex=i;audioMuted=false;full=i;trayOpen=false;controlsVisible=true
    }}
    fun showMosaic(){initialTileFocus=true;full=-1;trayOpen=false;controlsVisible=true}
    // The controls visibility effect owns initial focus; do not override Canal 1.
    // V17: the controls visibility effect is the sole focus owner for expanded channels.
    BackHandler(enabled=!blocked){
        if(!controlsVisible){trayOpen=false;controlsVisible=true;nexoV8Input++}
        else if(trayOpen){trayOpen=false;nexoV8Input++;runCatching{playFocus.requestFocus()}}
        else if(full>=0)showMosaic() else onHome()
    }
    TvViewport(Modifier.background(Color.Black)){u->
        val footerLift by androidx.compose.animation.core.animateDpAsState(u.space(if(trayOpen)145 else 0),tween(340,easing=FastOutSlowInEasing),label="mosaicFooter")
        val tileAreaShift by animateFloatAsState(if(trayOpen)1f else 0f,tween(340,easing=FastOutSlowInEasing),label="mosaicGridShift")
        val trayY by androidx.compose.animation.core.animateDpAsState(u.space(if(trayOpen)875 else 1038),tween(340),label="mosaicTrayY")
        val chromeAlpha by animateFloatAsState(if(controlsVisible)1f else 0f,tween(350),label="mosaicChrome")
        Box(Modifier.fillMaxSize().onPreviewKeyEvent{event->
            val code=event.nativeKeyEvent.keyCode
            if(event.type==KeyEventType.KeyUp&&compactKey!=0&&compactKey==code){compactKey=0;true}
            else if(event.type==KeyEventType.KeyDown&&event.key!=Key.Back){
                nexoV8Input++
                if(!controlsVisible&&!blocked&&full<0){
                    when(code){
                        android.view.KeyEvent.KEYCODE_DPAD_UP,android.view.KeyEvent.KEYCODE_DPAD_DOWN->{
                            if(channels.isNotEmpty()){
                                val delta=if(code==android.view.KeyEvent.KEYCODE_DPAD_UP)-1 else 1
                                val next=(audioIndex+delta+channels.size)%channels.size
                                if(next!=audioIndex){audioIndex=next;audioMuted=false}
                                runCatching{tileFocus.getOrNull(next)?.requestFocus()}
                            };compactKey=code;true
                        }
                        android.view.KeyEvent.KEYCODE_DPAD_LEFT,android.view.KeyEvent.KEYCODE_DPAD_RIGHT->{compactKey=code;true}
                        android.view.KeyEvent.KEYCODE_DPAD_CENTER,android.view.KeyEvent.KEYCODE_ENTER,android.view.KeyEvent.KEYCODE_NUMPAD_ENTER->{compactKey=code;openTile(audioIndex);true}
                        else->false
                    }
                }else if(!controlsVisible&&!blocked){controlsVisible=true;true}else false
            }else false
        }.clipToBounds().background(Brush.linearGradient(listOf(accent,androidx.compose.ui.graphics.lerp(accent,Color.Black,.55f),Color(0xFF111114))))){
            val verticalPair=channels.size==2&&NexoTvParity.enabled
            val columns=if(verticalPair)1 else if(channels.size<=2)channels.size.coerceAtLeast(1) else kotlin.math.ceil(kotlin.math.sqrt(channels.size.toDouble())).toInt()
            val rows=((channels.size+columns-1)/columns).coerceAtLeast(1)
            val width=if(verticalPair)540f-100f*tileAreaShift else minOf(820f,(1720f-(columns-1)*24f)/columns,(690f/rows-42f)*16f/9f).coerceAtLeast(110f)
            val height=width*9f/16f
            val gridHeight=rows*(height+50f)+(rows-1)*20f
            channels.forEachIndexed{i,ch->key(ch.id,ch.url){
                val row=i/columns;val col=i%columns
                val count=minOf(columns,channels.size-row*columns)
                val x=if(verticalPair)190f else (1920f-(count*width+(count-1)*24f))/2f+col*(width+24f)
                val y=if(verticalPair)(1080f-(2f*height+100f))/2f+row*(height+62f) else (1080f-gridHeight)/2f+row*(height+70f)-60f*tileAreaShift
                val p=players[i]
                val expansion by animateFloatAsState(if(full==i)1f else 0f,tween(650,easing=FastOutSlowInEasing),label="mosaicExpand$i")
                val visibility by animateFloatAsState(if(full<0||full==i)1f else 0f,tween(400),label="mosaicOther$i")
                val showTile=full<0&&!blocked
                var focused by remember{mutableStateOf(false)}
                // A mesma superficie de reproducao permanece nesta chave durante a expansao.
                Box(u.at(x*(1f-expansion),y*(1f-expansion),width+(1920f-width)*expansion,height+(1080f-height)*expansion)
                    .zIndex(if(full==i)3f else 1f).graphicsLayer{alpha=visibility}
                    .clip(u.round(18f*(1f-expansion))).background(Color.Black),contentAlignment=Alignment.Center){
                    if(p!=null)AndroidView(factory={ctx->(android.view.LayoutInflater.from(ctx).inflate(R.layout.smart_break_player,null) as PlayerView).apply{useController=false;resizeMode=androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM;player=p;isFocusable=false;isFocusableInTouchMode=false;descendantFocusability=android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS}},modifier=Modifier.fillMaxSize(),onRelease={it.player=null},update={if(it.player!==p)it.player=p})
                    else if(youtubeVideoId(ch.url)!=null){
                        if((secondaryReady&&i in youtubePreviewIndices)||full==i)NativeYoutubeEmbed(requireNotNull(youtubeVideoId(ch.url)),Modifier.fillMaxSize(),foreground&&!paused&&(full<0||full==i),i!=audioIndex||audioMuted,{playing->youtubeReady[ch.id]=playing;if(playing)errors.remove(ch.id)}, {err->if(err.isNullOrBlank())errors.remove(ch.id)else errors[ch.id]=err})
                        if(full<0&&i !in youtubePreviewIndices){Artwork(safeImage(ch.coverUrl),Modifier.fillMaxSize(),scale=androidx.compose.ui.layout.ContentScale.Crop);Copy("Pressione OK para assistir",u,25,600,align=TextAlign.Center)}
                        else if(foreground&&!paused&&(full<0||full==i)&&youtubeReady[ch.id]!=true&&!errors.containsKey(ch.id)){
                            NativeSpinner(u,Modifier.align(Alignment.Center).size(u.space(48)))
                        }
                    }else if(i in activeIndices&&!errors.containsKey(ch.id)){
                        if(foreground&&!paused&&(full<0||full==i))NativeSpinner(u,Modifier.align(Alignment.Center).size(u.space(48)))
                    }
                    else {Artwork(safeImage(ch.coverUrl),Modifier.fillMaxSize(),scale=androidx.compose.ui.layout.ContentScale.Crop);Copy(if(mosaicDirectStream(ch.url)&&i !in activeIndices)"Pressione OK para assistir" else "Canal offline",u,25,600,align=TextAlign.Center)}

                    if(p!=null&&full<0&&foreground&&!paused&&!errors.containsKey(ch.id)&&NexoV9PlayerWaiting(p))NativeSpinner(u,Modifier.align(Alignment.Center).size(u.space(48)))
                    if(errors.containsKey(ch.id)){
                        Artwork(safeImage(ch.coverUrl),Modifier.fillMaxSize(),scale=androidx.compose.ui.layout.ContentScale.Crop)
                        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.48f)))
                        NexoV8OfflineMessage(u,if(full==i)36 else 22)
                    }
                }
                if(expansion<.99f&&visibility>.01f){
                    Box(u.at(x,y,width,height).zIndex(4f).graphicsLayer{alpha=(1f-expansion)*visibility}
                        .focusRequester(tileFocus[i]).onFocusChanged{focused=it.isFocused;if(it.isFocused&&showTile&&audioIndex!=i){audioIndex=i;audioMuted=false}}
                        .focusProperties{canFocus=showTile;
                            down=if(!controlsVisible)FocusRequester.Cancel else if(verticalPair)tileFocus.getOrElse(i+1){playFocus}else playFocus;
                            up=if(!controlsVisible)FocusRequester.Cancel else if(verticalPair)tileFocus.getOrElse(i-1){FocusRequester.Cancel}else FocusRequester.Cancel;
                            left=if(controlsVisible)tileFocus.getOrElse(i-1){FocusRequester.Cancel}else FocusRequester.Cancel;
                            right=if(controlsVisible)tileFocus.getOrElse(i+1){FocusRequester.Cancel}else FocusRequester.Cancel}
                        .r27FocusRing(u,(controlsVisible&&focused&&showTile)||(!controlsVisible&&full<0&&audioIndex==i),18)
                        .clickable(interactionSource=remember{androidx.compose.foundation.interaction.MutableInteractionSource()},indication=null,enabled=showTile){openTile(i)})
                    Box(u.at(x,y+height+9f,width,38).zIndex(4f).graphicsLayer{alpha=(1f-expansion)*visibility},contentAlignment=Alignment.Center){
                        Box(Modifier.background(glass,u.round(12)).padding(horizontal=u.space(20),vertical=u.space(7))){Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(9))){Copy(ch.name,u,20,500,align=TextAlign.Center);if(audioIndex==i&&!paused&&!errors.containsKey(ch.id)){if(audioMuted)Copy("mudo",u,16,400)else NexoV8Speaker(u)}}}
                    }
                }
            }}
            if(full>=0)Box(Modifier.fillMaxSize().zIndex(5f).graphicsLayer{alpha=chromeAlpha}.background(Brush.verticalGradient(listOf(Color.Black.copy(alpha=.65f),Color.Transparent,Color.Transparent,Color.Black.copy(alpha=.78f)))))
            val waitingIndex=if(full>=0)full else audioIndex
            val waitingPlayer=players.getOrNull(waitingIndex)
            val waiting=full>=0&&NexoV9PlayerWaiting(waitingPlayer)
            if(!controlsVisible)NexoV9StreamingIndicator(u,!paused&&waiting,u.at(172,924,64,64).zIndex(8f))
            Box(Modifier.fillMaxSize().zIndex(6f)){
                if(!controlsVisible&&!blocked&&full>=0)Box(Modifier.size(u.space(1)).focusRequester(neutralFocus).focusable())
                if(controlsVisible||chromeAlpha>.01f)Box(Modifier.fillMaxSize().graphicsLayer{alpha=chromeAlpha}){
                CompositionLocalProvider(LocalControlsEnabled provides (!blocked&&controlsVisible)){

                val label=if(full<0)"Mosaico" else if(channels.getOrNull(full)?.name?.let{it.contains("cast",true)||it.contains("podcast",true)}==true||full==1)"Vídeo - Podcast" else "Vídeo"
                WatchHeader(u,payload?.optJSONObject("empresa").str("logo").ifBlank{payload?.optJSONObject("empresa").str("logo_url")},BuildConfig.STATION_NAME,Screen.VIDEO,accent,weather,1f,!blocked,avatar,onProfile,onCep,channelLabel=label,offline=full>=0&&channels.getOrNull(full)?.id?.let{errors.containsKey(it)}==true)
                val topTile=tileFocus.getOrNull(audioIndex)?:playFocus
                val firstCard=cardFocus.firstOrNull()?:playFocus
                NexoV7ChannelButton(u,"back",Modifier.offset(y=-footerLift).focusRequester(backFocus).r24SpatialFocusProperties{right=playFocus},icon="left",enabled=!blocked){onHome()}
                NexoV7ChannelButton(u,"play",Modifier.offset(y=-footerLift).focusRequester(playFocus).r24SpatialFocusProperties{left=backFocus;up=upFocus;down=downFocus;right=scheduleFocus},icon=if(paused)"play" else "pause",enabled=!blocked,loading=controlsVisible&&!paused&&waiting){paused=!paused}
                NexoV7ChannelButton(u,"up",Modifier.offset(y=-footerLift).focusRequester(upFocus).r24SpatialFocusProperties{down=playFocus;up=if(full<0)topTile else FocusRequester.Cancel;right=if(controlsVisible&&!interactionOpen)scheduleFocus else FocusRequester.Cancel},icon="up",enabled=!blocked){onAudio()}
                NexoV7ChannelButton(u,"down",Modifier.offset(y=-footerLift).focusRequester(downFocus).r24SpatialFocusProperties{up=playFocus;down=firstCard;right=if(controlsVisible&&!interactionOpen)scheduleFocus else FocusRequester.Cancel},icon="down",enabled=!blocked){onAudio()}
                LaunchedEffect(trayOpen){if(trayOpen&&!blocked){withFrameNanos{};runCatching{firstCard.requestFocus()}}}
                NexoV7ChannelButton(u,"schedule",Modifier.offset(y=-footerLift).focusRequester(scheduleFocus).r24SpatialFocusProperties{left=playFocus;right=if(v21PodcastFull)FocusRequester.Cancel else sparkFocus;down=firstCard},icon="calendar",enabled=!blocked){onSchedule()}
                if((!interactionOpen)&&!v21PodcastFull)NexoV7ChannelButton(u,"spark",Modifier.offset(y=-footerLift).focusRequester(sparkFocus).r24SpatialFocusProperties{left=scheduleFocus;down=firstCard},icon="spark",enabled=!blocked){onInteraction()}
                val program=nativeCurrentProgram(payload)
                Row(u.nexoV7AgoraAt().offset(y=-footerLift),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(15))){Badge(u,"Agora",accent);Column{Copy(program.str("nome"),u,26,700);Copy(program.str("horario_inicio").take(5)+" – "+program.str("horario_fim").take(5),u,18)}}
                Box(Modifier.offset(u.space(278),trayY).size(u.space(1440),u.space(175))){
                    Row(Modifier.onFocusChanged{trayOpen=it.hasFocus}.focusGroup(),horizontalArrangement=Arrangement.spacedBy(u.space(22))){
                        channels.forEachIndexed{i,ch->
                            var cardFocused by remember{mutableStateOf(false)}
                            val shape=u.round(18)
                            val image:Any?=safeImage(ch.coverUrl)
                            Box(Modifier.size(u.space(310),u.space(175)).focusRequester(cardFocus[i]).onFocusChanged{cardFocused=it.isFocused}.focusProperties{canFocus=controlsVisible&&!blocked;up=playFocus;left=cardFocus.getOrElse(i-1){FocusRequester.Cancel};right=cardFocus.getOrElse(i+1){FocusRequester.Cancel}}.r27FocusRing(u,cardFocused,18).clip(shape).background(glass).clickable(enabled=controlsVisible&&!blocked){openTile(i)},contentAlignment=Alignment.Center){
                                if(image!=null)Artwork(image,Modifier.fillMaxSize(),scale=androidx.compose.ui.layout.ContentScale.Fit)else Copy(ch.name,u,24,600,align=TextAlign.Center)
                                if(full==i)Box(Modifier.align(Alignment.TopEnd).padding(u.space(24)).background(nexoStationAccent(accent),u.round(9)).padding(horizontal=u.space(10),vertical=u.space(4))){Copy("no ar",u,18,700,color=r28BadgeInk())}
                            }
                        }
                        var mosaicCardFocused by remember{mutableStateOf(false)}
                        Box(Modifier.size(u.space(310),u.space(175)).focusRequester(cardFocus.last()).onFocusChanged{mosaicCardFocused=it.isFocused}.focusProperties{canFocus=controlsVisible&&!blocked;up=playFocus;left=cardFocus.getOrElse(channels.size-1){playFocus};right=FocusRequester.Cancel}.r27FocusRing(u,mosaicCardFocused,18).clip(u.round(18)).background(glass).clickable(enabled=controlsVisible&&!blocked){showMosaic()},contentAlignment=Alignment.Center){
                            NativeMosaicCardFace(u,mosaicCardFocused)
                            if(full<0)Box(Modifier.align(Alignment.TopEnd).padding(u.space(24)).background(nexoStationAccent(accent),u.round(9)).padding(horizontal=u.space(10),vertical=u.space(4))){Copy("no ar",u,18,700,color=r28BadgeInk())}
                        }

                    }
                }
                }
                }
            }
        }
    }
    NativePauseAds(pauseAdVisible,pauseAdImage,pauseProgram,pausePresenter,payload){paused=false;controlsVisible=true;nexoV8Input++}
}


// NEXO_HOME_P2_V1

// NEXO_NAV_COMPACT_V4

// NEXO_V5_VISUAL

// NEXO_V7_FOUR

// NEXO_V8_GUEST_CHANNELS

// NEXO_V9_STABILITY

// NEXO_LOCAL_V12_20261202

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V15_20261202

// NEXO_LOCAL_V16_20261202

// NEXO_LOCAL_V16_INTERATIVA_20261202

// NEXO_LOCAL_V17_20261202

// NEXO_LOCAL_V19_20261202

// NEXO_LOCAL_V20_20261202

// NEXO_LOCAL_V21_20261202

// NEXO_LOCAL_V28_20261203

// NEXO_LOCAL_V31_20261203

// NEXO_POSITIVA_RODADA_10A
