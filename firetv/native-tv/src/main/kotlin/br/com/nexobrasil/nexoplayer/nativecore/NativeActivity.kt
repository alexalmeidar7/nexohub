package br.com.nexobrasil.nexoplayer.nativecore

import android.os.Bundle
import coil.imageLoader
import coil.request.ImageRequest
import androidx.compose.ui.platform.LocalContext
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.runtime.*
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import kotlinx.coroutines.withTimeoutOrNull
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.ui.graphics.Color
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.Metadata
import androidx.media3.extractor.metadata.icy.IcyInfo
import androidx.media3.extractor.metadata.id3.TextInformationFrame
import androidx.media3.common.PlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

class NativeActivity : ComponentActivity() {
    private var playerState by mutableStateOf<ExoPlayer?>(null)
    private val player get()=requireNotNull(playerState)
    private var resumeOnForeground=false
    private val spectrum = PcmSpectrum()
    private var activity by mutableIntStateOf(0)
    private var hidden by mutableStateOf(false)
    private var interactionAvailable=false
    private var interactionNavigating=false
    private var interactionKey by mutableIntStateOf(0)
    private var consumedKey: Int? = null
    private var diagnostic by mutableStateOf(false)
    private var foreground by mutableStateOf(true)
    private var menuPresses=0
    private var lastMenuPress=0L
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = 5894
        val http=DefaultHttpDataSource.Factory().setUserAgent("NexoTV/"+BuildConfig.VERSION_NAME).setConnectTimeoutMs(15000).setReadTimeoutMs(20000)
        playerState = ExoPlayer.Builder(this,LevelingRenderers(this)).setLoadControl(nativeLoadControl(this)).setMediaSourceFactory(DefaultMediaSourceFactory(this).setDataSourceFactory(androidx.media3.datasource.DefaultDataSource.Factory(this,http))).build().apply {
            setAudioAttributes(AudioAttributes.DEFAULT,false)
        }
        val info=applicationInfo
        runCatching { android.util.Log.i("NexoLauncher","package="+packageName+" icon="+resources.getResourceName(info.icon)+" banner="+resources.getResourceName(info.banner)+" model="+android.os.Build.MODEL+" sdk="+android.os.Build.VERSION.SDK_INT) }
        setContent { playerState?.let{NativeTv(it, spectrum, activity,foreground,diagnostic,interactionKey) { compact,prompt,navigating -> hidden=compact;interactionAvailable=prompt;interactionNavigating=navigating }} }
    }
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_UP && consumedKey == event.keyCode) {
            consumedKey = null
            return true
        }
        if(event.keyCode==KeyEvent.KEYCODE_MENU&&event.action==KeyEvent.ACTION_DOWN&&event.repeatCount==0){val now=android.os.SystemClock.elapsedRealtime();menuPresses=if(now-lastMenuPress<1800)menuPresses+1 else 1;lastMenuPress=now;if(menuPresses>=3){diagnostic=!diagnostic;menuPresses=0};consumedKey=event.keyCode;return true}
        if (event.action == KeyEvent.ACTION_DOWN) {
            // R21: held activation keys cannot fall through and wake the transport.
            if(event.repeatCount>0 && consumedKey==event.keyCode)return true
            // BACK must reach the compact-mode handler before chrome is restored.
            if (event.keyCode == KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event)
            if(interactionAvailable&&r21ActivationKey(event.keyCode)){if(event.repeatCount==0){interactionAvailable=false;interactionNavigating=true;interactionKey++};consumedKey=event.keyCode;return true}
            if(!interactionNavigating) activity++
            if (hidden && !interactionNavigating && event.keyCode != KeyEvent.KEYCODE_BACK) {
                hidden = false
                consumedKey = event.keyCode
                return true
            }
        }
        // NEXO_FOCUS_V17_4: contain only the known Compose detached-focus exception.
        return try {
            super.dispatchKeyEvent(event)
        } catch (e: IllegalStateException) {
            val directional=event.keyCode in setOf(KeyEvent.KEYCODE_DPAD_UP,KeyEvent.KEYCODE_DPAD_DOWN,KeyEvent.KEYCODE_DPAD_LEFT,KeyEvent.KEYCODE_DPAD_RIGHT)
            if(!directional||e.message?.contains("FocusRequester is not initialized")!=true)throw e
            android.util.Log.w("NexoFocus", "Ignored stale D-pad focus target", e)
            if(event.action==KeyEvent.ACTION_DOWN){consumedKey=event.keyCode;activity++}
            true
        }
    }
    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        if(event.actionMasked==MotionEvent.ACTION_SCROLL||event.actionMasked==MotionEvent.ACTION_BUTTON_PRESS)activity++
        return super.dispatchGenericMotionEvent(event)
    }
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if(event.actionMasked==MotionEvent.ACTION_DOWN)activity++
        return super.dispatchTouchEvent(event)
    }
    override fun onStart() { super.onStart();foreground=true;if(resumeOnForeground&&playerState!=null){resumeOnForeground=false;player.play()} }
    override fun onStop() { foreground=false;if(playerState!=null){resumeOnForeground=player.playWhenReady;player.pause()};super.onStop() }
    override fun onDestroy() { if(playerState!=null)player.release();super.onDestroy() }
}

internal enum class Screen { HOME, AUDIO, VIDEO, SCHEDULE, CATALOG, PROFILE, SEARCH, HISTORY }
internal fun JSONObject?.str(key: String): String = (this?.opt(key) as? String).orEmpty()
internal fun JSONObject?.rows(key: String): List<JSONObject> {
    val a=this?.optJSONArray(key) ?: return emptyList()
    return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
}
internal fun JSONObject?.strings(key: String): List<String> {
    val a=this?.optJSONArray(key) ?: return emptyList()
    return (0 until a.length()).mapNotNull { a.opt(it) as? String }
}
internal val brasilia = ZoneId.of("America/Sao_Paulo")

// Normalize both response shapes without replacing valid synchronized metadata.
internal fun nativeDisplayMetadata(data:JSONObject?):JSONObject? {
    val nested=data?.optJSONObject("musicData")
    val title=nested.str("titulo").ifBlank{data.str("musica")}.trim()
    if(title.isBlank())return null
    return (nested?.let{JSONObject(it.toString())}?:JSONObject()).apply{
        put("titulo",title)
        put("artista",nested.str("artista").ifBlank{data.str("artista")})
        put("capa",nested.str("capa").ifBlank{data.str("capa")})
        if(!has("duracao"))put("duracao",data?.optDouble("duracao",0.0)?:0.0)
        if(isNativeBreak(this)){
            val duration=listOf(nested?.optDouble("duracao",Double.NaN),data?.optDouble("duracao",Double.NaN)).filterNotNull().firstOrNull{it.isFinite()&&it>0.0}
            if(duration!=null)put("nexoV32BreakDuration",duration)
            val start=(if(NexoTvParity.enabled)listOf(data?.opt("syncTrackStartTime"),data?.opt("musicStartTime"),nested?.opt("startTime"),nested?.opt("startedAt")) else listOf(data?.opt("musicStartTime"),data?.opt("syncTrackStartTime"),nested?.opt("startTime"),nested?.opt("startedAt"))).map{nativeEpoch(it)}.firstOrNull{it>0L}
            if(start!=null)put("nexoV32BreakStart",start)
        }
    }
}
internal fun safeImage(url: String): String? = url.takeIf { it.startsWith("https://") || it.startsWith("http://") }

@Composable
private fun NativeTv(player: ExoPlayer, spectrum:PcmSpectrum, activity: Int, foreground:Boolean, diagnostic:Boolean, interactionKey:Int, onHidden: (Boolean,Boolean,Boolean)->Unit) {
    val api = remember { HouseMixClient(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_ANON_KEY) }
    val gatewayMusic=BuildConfig.STATION_SLUG in BuildConfig.GATEWAY_STATIONS.split(",")
    var startup by remember { mutableStateOf(true) }
    var entryPending by remember { mutableStateOf(true) }
    var guestName by remember { mutableStateOf("Visitante") }
    var guestAvatar by remember { mutableIntStateOf(R.drawable.visitor_avatar) }
    var startupStage by remember { mutableStateOf("carregando dados da rádio") }
    var station by remember { mutableStateOf<StationBootstrap?>(null) }
    var payload by remember { mutableStateOf<JSONObject?>(null) }
    var track by remember { mutableStateOf<JSONObject?>(null) }
    var artistArtwork by remember { mutableStateOf("") }
    var incomingTrack by remember { mutableStateOf<JSONObject?>(null) }
    var liveResponseHasArtwork by remember { mutableStateOf(false) }
    var incomingArtistArtwork by remember { mutableStateOf("") }
    // V34: side-channel only. Never changes SyncTrack, timestamps or playback.
    val smartBackgrounds=remember(station?.ownerId){mutableStateMapOf<String,NexoBackgroundSpec>()}
    fun acceptSmartBackground(data:JSONObject){
        val spec=nexoReadBackground(data)?:return
        if(smartBackgrounds[spec.key]==spec)return
        if(smartBackgrounds.size>=12&&spec.key !in smartBackgrounds)smartBackgrounds.keys.firstOrNull()?.let{smartBackgrounds.remove(it)}
        smartBackgrounds[spec.key]=spec
    }
    var incomingStart by remember { mutableLongStateOf(0L) }
    var metadataHistory by remember { mutableStateOf(NativeSyncHistory<JSONObject>()) }
    val channelSync = remember { mutableMapOf<Triple<String, String, String>, NativeSmartSync<JSONObject>>() }
    var sync by remember { mutableStateOf<NativeSmartSync<JSONObject>?>(null) }
    var syncStatus by remember{mutableStateOf(SyncStatus())}
    var syncEpoch by remember{mutableLongStateOf(0L)}
    var estimatedPlayback by remember{mutableStateOf(false)}
    var trackStart by remember { mutableLongStateOf(0L) }
    fun bindSync(channel: StationChannel?) {
        sync?.resetPlayback(keepTrack = false)
        sync = channel?.takeUnless { youtubeVideoId(it.url) != null }?.let {
            channelSync.getOrPut(Triple(it.type, it.id, it.url)) {
                NativeSmartSync(metadataHistory)
            }
        }
        track = null
        estimatedPlayback = false
        artistArtwork = ""
        trackStart = 0L
        syncEpoch = 0L
        syncStatus = SyncStatus(if (channel != null && sync == null) "Sem sincronização confirmada" else "Aguardando reprodução")
    }
    var fadeRequest by remember { mutableIntStateOf(0) }
    var smartQueue by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var smartIndex by remember { mutableIntStateOf(0) }
    var smartSerial by remember { mutableIntStateOf(0) }
    var smartFailures by remember { mutableIntStateOf(0) }
    var positivaPlayedSerial by remember { mutableIntStateOf(-1) }
    var positivaInitialSeek by remember { mutableLongStateOf(0L) }
    var smartAttempt by remember { mutableStateOf("") }
    var smartLatched by remember { mutableStateOf(false) }
    var smartDeadline by remember { mutableLongStateOf(0L) }
    var smartCompletedBreak by remember(station?.ownerId) { mutableStateOf("") }
    var smartWindow by remember(station?.ownerId) { mutableStateOf<V32BreakWindow?>(null) }
    var smartBreakChannel by remember { mutableStateOf("") }
    var smartInitialRemaining by remember { mutableLongStateOf(0L) }
    var smartInitialProgress by remember { mutableFloatStateOf(0f) }
    var smartElapsedOrigin by remember{mutableLongStateOf(0L)}
    var smartClockOrigin by remember{mutableLongStateOf(0L)}
    var smartBreakEpoch by remember{mutableLongStateOf(0L)}
    var smartTimelineDurations by remember{mutableStateOf<List<Long>>(emptyList())}
    var smartSlot by remember{mutableLongStateOf(-1L)}
    fun smartElapsed():Long {val window=smartWindow?:return 0L;return ((window.duration*1000.0).toLong()-(window.deadline-android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0L)).coerceAtLeast(0L)}
    fun smartPosition():NexoV20Slot?=nexoV20Slot(smartTimelineDurations,smartElapsed())
    var smartRemaining by remember { mutableLongStateOf(0L) }
    var smartProgress by remember { mutableFloatStateOf(0f) }
    var screen by remember { mutableStateOf(Screen.PROFILE) }
    var mosaic by remember { mutableStateOf(false) }
    var mosaicReturn by remember { mutableStateOf<StationChannel?>(null) }
    var returnScreen by remember { mutableStateOf(Screen.HOME) }
    var leavingScreen by remember { mutableStateOf(false) }
    var videoTrayFocused by remember { mutableStateOf(false) }
    var smartChatFocused by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }
    var playerError by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    var playing by remember(player) { mutableStateOf(player.isPlaying) }
    var youtubePlaying by remember { mutableStateOf(false) }
    var buffering by remember(player) { mutableStateOf(player.playbackState==Player.STATE_BUFFERING) }
    var selected by remember { mutableStateOf<StationChannel?>(null) }
    var audioIntent by remember { mutableStateOf(true) }
    var controls by remember { mutableStateOf(true) }
    var controlsWake by remember { mutableIntStateOf(0) }
    var interaction by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var campaigns by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var campaignsReady by remember { mutableStateOf(false) }
    var pendingWatch by remember { mutableStateOf<Triple<StationChannel,Screen,Boolean>?>(null) }
    var sponsorUrls by remember { mutableStateOf<List<String>>(emptyList()) }
    var weather by remember { mutableStateOf<JSONObject?>(null) }
    val context=LocalContext.current
    val prefs=remember { context.getSharedPreferences("native_tv_settings",0) }
    val services=remember { NativeServices(api,context) }
    val scope=rememberCoroutineScope()

    fun transition(action:()->Unit){
        if(leavingScreen)return
        if(screen==Screen.PROFILE||screen==Screen.AUDIO){leavingScreen=true;scope.launch{delay(if(screen==Screen.PROFILE) 370L else 240L);action();leavingScreen=false}}else action()
    }
    var account by remember { mutableStateOf<JSONObject?>(null) }
    var directMyArea by remember { mutableStateOf(false) }
    var restoringProfile by remember { mutableStateOf(true) }
    var profileFetched by remember(account.str("id"),station?.ownerId){mutableStateOf(false)}
    var listenerProfile by remember(account.str("id"),station?.ownerId){mutableStateOf<JSONObject?>(null)}
    var selectedProfileId by remember(account.str("id"),station?.ownerId){mutableStateOf("")}
    LaunchedEffect(account.str("id"),station?.ownerId,screen==Screen.PROFILE){val user=account.str("id");val owner=station?.ownerId?:return@LaunchedEffect;if(user.isNotBlank())try{listenerProfile=services.listenerProfile(owner,user)}catch(e:CancellationException){throw e}catch(_:Exception){}finally{profileFetched=true}}
    val mainProfileName=listenerProfile.str("nome").ifBlank{nativeGoogleName(account)}.ifBlank{guestName}
    val mainAvatar=if(account!=null)nativeProfileAvatar(listenerProfile.str("avatar_url").takeUnless{it.substringBefore('?').endsWith("/avatars/usr-default.png")}.orEmpty().ifBlank{nativeGooglePhoto(account)})else guestAvatar
    val selectedProfile=listenerProfile.rows("sub_profiles").firstOrNull{it.str("id")==selectedProfileId}
    val displayProfileName=selectedProfile.str("name").ifBlank{mainProfileName}
    val displayAvatar=if(selectedProfile!=null)nativeProfileAvatar(selectedProfile.str("avatar_url"))else mainAvatar
    val smartAnalytics=remember(context){NexoV20Analytics(context)}
    LaunchedEffect(smartAnalytics,account.str("id")){val user=account.str("id");var retry=60_000L;while(true){delay(retry);retry=if(smartAnalytics.flush(user,services))60_000L else (retry*2).coerceAtMost(600_000L)}}
    var ad by remember { mutableStateOf<JSONObject?>(null) }
    var adFromHome by remember { mutableStateOf(false) }
    var adEnding by remember { mutableStateOf(false) }
    var catalogEpisode by remember { mutableStateOf<JSONObject?>(null) }
    var catalogResumeLive by remember { mutableStateOf(false) }
    var resumeAfterAd by remember { mutableStateOf(true) }
    val prerollFrequency=remember{NativePrerollFrequency()}
    var activeAdPlacement by remember{mutableStateOf("")}
    LaunchedEffect(station?.ownerId,account.str("id")){val owner=station?.ownerId?:return@LaunchedEffect;val user=account.str("id");if(user.isBlank())return@LaunchedEffect;kotlinx.coroutines.supervisorScope{
        launch{try{val songs=services.listAccountLikes(owner,user);for(song in songs.take(10)){val url=safeImage(song.str("capa"))?:continue;context.imageLoader.enqueue(ImageRequest.Builder(context).data(url).size(320,320).build())}}catch(e:CancellationException){throw e}catch(_:Exception){}}
        launch{try{val pid=services.friendProfileId(owner,user);if(pid.isNotBlank())services.friends(owner,pid)}catch(e:CancellationException){throw e}catch(_:Exception){}}
        launch{try{services.v23Ranking(owner)}catch(e:CancellationException){throw e}catch(_:Exception){}}
        launch{try{NexoV23Top10.sync(context,services,owner,user,resolve=false)}catch(e:CancellationException){throw e}catch(_:Exception){}}
    }}
    LaunchedEffect(Unit){
        try{account=services.restore()}catch(e:CancellationException){throw e}catch(e:Exception){
            // Network or auth service failure is not an explicit logout. Preserve encrypted session.
            android.util.Log.w("NexoAuth","Session restore failed; stored session preserved",e)
            delay(1200L)
            try{account=services.restore()}catch(e:CancellationException){throw e}catch(_:Exception){}
        }finally{restoringProfile=false}
    }
    // R29: warm the actual Top 10 in parallel with startup, and refresh on playlist changes.
    // This effect is deliberately not a child of the splash timeout.
    val r29Owner=station?.ownerId.orEmpty()
    val r29User=account.str("id")
    val r29Revision=NexoV23Top10.revision
    val perfTopRows=remember(r29Owner,r29User,r29Revision){
        if(r29Owner.isBlank()||r29User.isBlank())emptyList() else NexoV23Top10.read(context,r29Owner,r29User)
    }
    val r29Artists=remember(perfTopRows){R29BackgroundRules.orderedArtists(perfTopRows.map{it.str("artista")})}
    val perfSongKeys=remember(perfTopRows){perfTopRows.map{NexoV23Top10.songKey(it)}}
    LaunchedEffect(r29Owner,r29User,perfSongKeys,foreground,catalogEpisode!=null,mosaic,ad!=null){
        if(foreground&&catalogEpisode==null&&!mosaic&&ad==null&&perfTopRows.isNotEmpty()){
            // Do not pre-download YouTube video data. Prepare playlist links and covers in advance.
            for(row in perfTopRows){
                safeImage(row.str("capa"))?.let{context.imageLoader.execute(ImageRequest.Builder(context).data(it).size(320,320).build())}
                delay(80L)
            }
            delay(1500L)
            try{NexoV23Top10.resolveMissing(context,services,r29Owner,r29User)}catch(e:CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoPerformance","Clip metadata warm failed",e)}
        }
    }
    LaunchedEffect(r29Owner,r29User,r29Artists,foreground,catalogEpisode!=null,mosaic,ad!=null){
        if(foreground&&catalogEpisode==null&&!mosaic&&ad==null&&r29Owner.isNotBlank()&&r29User.isNotBlank()&&r29Artists.isNotEmpty()){
            val approved=r29Artists.associateWith{smartBackgrounds[nexoBackgroundKey(it)]?.images.orEmpty()}
            R29TopBackgrounds.warm(context,r29Owner,r29User,r29Artists,approved)
        }
    }
    var location by remember { mutableStateOf(readWeatherLocation(prefs)) }
    var cep by remember { mutableStateOf(prefs.getString("cep","").orEmpty()) }
    val registeredCep=listenerProfile.str("cep").filter{it.isDigit()}.takeIf{it.length==8}.orEmpty()
    val accountCepKey=account.str("id")+"|"+station?.ownerId.orEmpty()+"|"+registeredCep
    LaunchedEffect(accountCepKey,profileFetched){
        if(!profileFetched&&account!=null)return@LaunchedEffect
        if(account==null||registeredCep.isBlank()){cep=prefs.getString("cep","").orEmpty();location=readWeatherLocation(prefs);return@LaunchedEffect}
        val key="v23_account_cep:"+accountCepKey
        val cached=runCatching{JSONObject(prefs.getString(key,"").orEmpty())}.getOrNull()
        if(cached!=null){cep=registeredCep;location=cached;return@LaunchedEffect}
        cep=registeredCep;location=null
        try{val resolved=nexoV23ResolveCep(api,registeredCep);prefs.edit().putString(key,resolved.toString()).apply();location=resolved}catch(e:CancellationException){throw e}catch(_:Exception){}
    }
    var panel by remember { mutableStateOf<String?>(null) }
    var panelPinned by remember { mutableStateOf(false) }
    var suspendedPin by remember { mutableStateOf<String?>(null) }
    fun showTemporaryPanel(next:String){if(panelPinned){suspendedPin=panel;panelPinned=false};panel=next}
    fun restorePinnedPanel(){panel=suspendedPin;panelPinned=suspendedPin!=null;suspendedPin=null}
    var scheduleOpening by remember { mutableStateOf(false) }
    var interactionReturn by remember { mutableIntStateOf(0) }
    var fromInteraction by remember { mutableStateOf(false) }
    var compactInteraction14 by remember{mutableStateOf(false)}

    var v27SuppressVideoWake by remember{mutableIntStateOf(-1)}
    fun exitInteraction19(){interaction=false;interactionReturn++;if(compactInteraction14){controls=false;v27SuppressVideoWake=activity}else{controls=true;controlsWake++}}
    fun closePanel(){if(screen in listOf(Screen.AUDIO,Screen.VIDEO)&&panel=="chat"&&!controls)v27SuppressVideoWake=activity;if(fromInteraction||compactInteraction14)exitInteraction19();fromInteraction=false;panelPinned=false;restorePinnedPanel();interaction=false}
    var forecast by remember { mutableStateOf<JSONObject?>(null) }
    var lyrics by remember { mutableStateOf<String?>(null) }
    var history by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var historyLoading by remember { mutableStateOf(false) }
    var historyError by remember { mutableStateOf(false) }
    var historyFetchedAt by remember { mutableLongStateOf(0L) }
    var historyWarmFinished by remember { mutableStateOf(false) }
    val audio = station?.channels.orEmpty().filter { it.type == "audio_live" }
    val video = remember(station){nativeVideoChannels(station?.channels.orEmpty(),BuildConfig.STATION_SLUG)}
    val stationName = station?.name ?: BuildConfig.STATION_NAME

    var playbackAttempt by remember { mutableIntStateOf(0) }
    var recoveryCount by remember { mutableIntStateOf(0) }
    var totalRecoveries by remember{mutableIntStateOf(0)}
    var liveRequested by remember{mutableStateOf(false)}
    var musicReads by remember{mutableIntStateOf(0)}
    var verifiedWakes by remember{mutableIntStateOf(0)}
    var musicMode by remember{mutableStateOf("Consulta 2s")}
    var lastMusicResponse by remember{mutableLongStateOf(0L)}
    var lastMusicRtt by remember{mutableLongStateOf(0L)}
    var forcePolling by remember{mutableStateOf(prefs.getBoolean("music_force_polling",false))}
    fun liveItem(channel:StationChannel):MediaItem {
        val url=channel.url.trim()
        val item=MediaItem.Builder().setMediaId(channel.id).setUri(url)
        if(url.contains(".m3u8",ignoreCase=true))item.setMimeType(MimeTypes.APPLICATION_M3U8)
        return item.build()
    }
    fun resumeLive(autoplay:Boolean) {
        liveRequested=autoplay
        if(youtubeVideoId(selected?.url.orEmpty())!=null)return
        if(player.mediaItemCount==0)return
        if(player.playbackState==Player.STATE_IDLE || player.playbackState==Player.STATE_ENDED || player.playerError!=null) {
            sync?.resetPlayback();syncEpoch=0L
            selected?.let{player.setMediaItem(liveItem(it))};player.prepare()
        }
        playerError=null
        if(autoplay&&!player.isPlaying){if(selected?.type=="video_live")player.volume=1f else{player.volume=0f;fadeRequest++}}
        player.playWhenReady=autoplay
        if(autoplay) playbackAttempt++
    }
    fun smartMediaFor(breakEpoch:Long):List<JSONObject>{
        val breakTime=java.time.Instant.ofEpochMilli(breakEpoch).atZone(brasilia);val date=breakTime.toLocalDate().toString();val program=nativeCurrentProgram(payload,breakTime).str("id")
        val media=campaigns.filter{it.str("start_date")<=date&&it.str("end_date")>=date&&(it.strings("program_ids").isEmpty()||program in it.strings("program_ids"))}.sortedBy{it.str("id")}.flatMap{campaign->campaign.rows("media").map{creative->JSONObject(creative.toString()).put("nexoCampaignId",campaign.str("id"))}}.filter{it.str("url").startsWith("https://")}
        return smartBreakVideoMedia(media).sortedBy{it.str("url")+"|"+it.str("id")}.shuffled(kotlin.random.Random((breakEpoch/1000L) xor station?.ownerId.orEmpty().hashCode().toLong()))
    }
    var pauseAdsRequested by remember { mutableStateOf(false) }
    fun select(channel: StationChannel, destination: Screen, autoplay: Boolean = true, allowCampaignWait:Boolean=true) {
        if(channel !in station?.channels.orEmpty()){android.util.Log.w("NexoChannels","Rejected stale or unregistered channel");return}
        pauseAdsRequested=false
        val watch=destination==Screen.AUDIO||destination==Screen.VIDEO
        val now=System.currentTimeMillis()
        val date=LocalDate.now(brasilia).toString()
        val program=nativeCurrentProgram(payload).str("id")
        val placement=if(channel.type=="audio_live")"preroll_audio" else "preroll_video"
        val eligible=watch&&autoplay&&prerollFrequency.eligible(placement,channel.id,now)
        if(watch&&autoplay&&!campaignsReady&&allowCampaignWait&&!isNativeBreak(incomingTrack)){pendingWatch=Triple(channel,destination,autoplay);return}
        pendingWatch=null
        mosaic=false
        val candidates=if(eligible) campaigns.filter{it.str("start_date")<=date&&it.str("end_date")>=date&&(it.strings("program_ids").isEmpty()||program in it.strings("program_ids"))}.sortedBy{it.str("id")}.flatMap{it.rows("media")}.filter{it.str("placement")==placement&&it.str("url").startsWith("https://")} else emptyList()
        // Source metadata takes priority when entering either live radio channel.
        val sourceIsBreak=watch&&youtubeVideoId(channel.url)==null&&isNativeBreak(incomingTrack)
        val nextAd=if(sourceIsBreak) null else candidates.getOrNull(if(candidates.isEmpty())0 else ((now/300000)%candidates.size).toInt())
        // Live must not wait on the commercial API.
        if(nextAd!=null)player.pause()
        smartQueue=emptyList()
        if(youtubeVideoId(channel.url)!=null){
            player.pause();player.stop();player.clearMediaItems();bindSync(channel);selected=channel;youtubePlaying=false
        }else if(selected?.id!=channel.id||selected?.type!=channel.type||selected?.url!=channel.url||player.mediaItemCount==0||player.playerError!=null){
            bindSync(channel)
            player.setMediaItem(liveItem(channel));selected=channel;recoveryCount=0
            android.util.Log.i("NexoPlayback","SELECT "+channel.type+" host="+android.net.Uri.parse(channel.url.trim()).host)
            player.prepare()
        }
        playerError=null;resumeAfterAd=autoplay;adFromHome=nextAd!=null&&screen==Screen.HOME;adEnding=false;ad=nextAd
        if(watch)prerollFrequency.enter(placement,channel.id)
        activeAdPlacement=if(nextAd!=null)placement else ""
        if(watch)android.util.Log.i("NexoPlayback","PREROLL placement="+placement+" eligible="+eligible+" campaignsReady="+campaignsReady+" candidates="+candidates.size)
        screen=destination;controls=true
        resumeLive(autoplay&&nextAd==null)
        if(destination==Screen.AUDIO&&autoplay&&nextAd==null&&!sourceIsBreak){player.volume=0f;fadeRequest++}
    }
    LaunchedEffect(pendingWatch){
        val request=pendingWatch?:return@LaunchedEffect
        val ready=withTimeoutOrNull(8_000L){while(!campaignsReady)delay(100);true}==true
        if(pendingWatch==request){if(ready)select(request.first,request.second,request.third,false)else{pendingWatch=null;notice="Não foi possível verificar a publicidade. Tente novamente."}}
    }
    fun toggle() {
        val wasRequested=liveRequested
        val inChannel=screen==Screen.AUDIO||screen==Screen.VIDEO
        if(youtubeVideoId(selected?.url.orEmpty())!=null){liveRequested=!liveRequested;pauseAdsRequested=inChannel&&wasRequested&&!liveRequested;return}
        if (selected == null) { audio.firstOrNull()?.let { select(it,screen) }; return }
        if (liveRequested && player.playbackState != Player.STATE_ENDED && playerError == null) {
            liveRequested=false;player.pause();pauseAdsRequested=inChannel
        } else {
            pauseAdsRequested=false
            recoveryCount=0
            resumeLive(true)
        }
        if (selected?.type == "audio_live") audioIntent = player.playWhenReady
    }
    fun home() {
        pauseAdsRequested=false
        mosaic=false
        pendingWatch=null;ad=null;smartQueue=emptyList();prerollFrequency.home()
        if (selected?.type == "video_live" || selected==null) {
            bindSync(null)
            player.stop(); player.clearMediaItems(); selected = null
            audio.firstOrNull()?.let { select(it,Screen.HOME,audioIntent) }
        }
        screen = Screen.HOME
        interaction = false
    }
    fun openPage(destination: Screen) {
        pauseAdsRequested=false
        directMyArea=false
        pendingWatch=null
        returnScreen = screen
        screen = destination
        interaction = false
        controls = true
    }
    // The schedule button remains loading until NativeLayout has prepared the grid.
    var nexoV8BackAt by remember{mutableLongStateOf(0L)}
    fun back(){
        if((screen==Screen.HOME&&!entryPending||screen==Screen.PROFILE&&!directMyArea)&&!startup&&!mosaic&&ad==null&&pendingWatch==null&&panel==null&&notice==null&&!interaction&&!scheduleOpening){
            val now=android.os.SystemClock.elapsedRealtime()
            if(nexoV8BackAt>0L&&now-nexoV8BackAt<=1800L){nexoV8BackAt=0L;notice="Deseja sair do "+stationName+" Play?"}else nexoV8BackAt=now
            return
        }
        nexoV8BackAt=0L
        if (ad!=null) return
        if(pendingWatch!=null){pendingWatch=null;return}
        if (notice != null) notice = null
        else if (panel == "chat" || panel != null && !panelPinned) closePanel()
        else if(scheduleOpening){scheduleOpening=false}
        else if (startup || entryPending) return
        else if (interaction) {exitInteraction19()}
        else if (mosaic && screen==Screen.VIDEO) home()
        else if ((screen==Screen.VIDEO||screen==Screen.AUDIO)&&!controls){v27SuppressVideoWake=-1;controls=true;controlsWake++}
        else if (screen in listOf(Screen.SCHEDULE,Screen.HISTORY,Screen.PROFILE,Screen.SEARCH,Screen.CATALOG)) screen = returnScreen
        else home()
    }
    fun animatedBack(){if((screen==Screen.HOME&&!mosaic)||(screen==Screen.PROFILE&&!directMyArea)){back();return};if((screen==Screen.AUDIO||screen==Screen.VIDEO)&&!controls&&ad==null&&pendingWatch==null&&(panel==null||panel=="chat"&&panelPinned)&&notice==null&&!interaction&&!scheduleOpening&&!entryPending){back();return};if(ad==null&&pendingWatch==null&&(panel==null||panelPinned)&&notice==null&&!interaction&&!scheduleOpening&&!entryPending)transition{back()}else back()}
    BackHandler(!startup){animatedBack()}
    val syncWindow = remember { androidx.media3.common.Timeline.Window() }
    fun playbackWindow(): androidx.media3.common.Timeline.Window? {
        val timeline = player.currentTimeline
        val index = player.currentMediaItemIndex
        return if (index in 0 until timeline.windowCount) timeline.getWindow(index, syncWindow) else null
    }
    fun syncPosition(window: androidx.media3.common.Timeline.Window?): Long =
        player.currentPosition + (window?.positionInFirstPeriodMs ?: 0L)
    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onMetadata(metadata:Metadata){
                if(player.playbackState==Player.STATE_IDLE)return
                var title="";var artist="";var icy=false
                for(i in 0 until metadata.length())when(val entry=metadata.get(i)){
                    is IcyInfo->{ title=entry.title.orEmpty(); icy=true }
                    is TextInformationFrame->when(entry.id){
                        "TIT2","TT2"->{ title=entry.values.firstOrNull().orEmpty(); icy=false }
                        "TPE1","TP1"->artist=entry.values.firstOrNull().orEmpty()
                    }
                }
                if (title.isNotBlank()) sync?.timedMetadata(SyncSignal(title, artist, syncPosition(playbackWindow()), icy))
            }
            override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
                sync?.resetPlayback()
                syncEpoch = 0L
            }
            override fun onIsPlayingChanged(isPlaying: Boolean) { playing = isPlaying; if(isPlaying){playerError=null;android.util.Log.i("NexoPlayback","LIVE_PLAYING")} }
            override fun onPlaybackStateChanged(playbackState: Int) { buffering = playbackState == Player.STATE_BUFFERING;android.util.Log.i("NexoPlayback","STATE="+playbackState+" requested="+player.playWhenReady) }
            override fun onPlaybackSuppressionReasonChanged(playbackSuppressionReason:Int){android.util.Log.w("NexoPlayback","SUPPRESSION="+playbackSuppressionReason)}
            override fun onPlayerError(error: PlaybackException) {
                android.util.Log.w("NexoPlayback",error.errorCodeName,error)
                val cause=generateSequence<Throwable>(error){it.cause}.take(8).toList()
                val http=cause.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode
                val detail=http?.let{"HTTP "+it}?:cause.last().javaClass.simpleName
                android.util.Log.w("NexoPlayback","LIVE_FAILURE code="+error.errorCodeName+" detail="+detail+" channel="+selected?.type)
                playerError = "Sinal indisponível ("+error.errorCodeName+" · "+detail+"). Pressione Play para tentar novamente."
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }
    LaunchedEffect(retry) {
        failure = null
        startup = true
        startupStage = "carregando dados da rádio"
        withFrameNanos { }
        withFrameNanos { }
        val cacheKey="station_bootstrap:r28:"+BuildConfig.STATION_SLUG
        if(station==null){runCatching{val cached=r28ScopedPayload(JSONObject(prefs.getString(cacheKey,"").orEmpty()));val cachedAt=prefs.getLong(cacheKey+":at",0);if(System.currentTimeMillis()-cachedAt in 0L..stationCacheMaxAgeMs(api.readsStationComputer)){val cachedStation=StationBootstrap.fromJson(cached);if(cachedStation.ownerId.isNotBlank()){payload=cached;station=cachedStation}}}}
        try {
            val data = api.stationPayload(BuildConfig.STATION_SLUG)
            val resolved=StationBootstrap.fromJson(data)
            check(resolved.ownerId.isNotBlank())
            val changedOwner=station?.ownerId!=resolved.ownerId
            if(changedOwner){liveResponseHasArtwork=false;bindSync(null);channelSync.clear();metadataHistory = NativeSyncHistory();incomingTrack=null;incomingStart=0L;if(selected!=null){player.stop();player.clearMediaItems();selected=null}}
            station = resolved
            payload = data
            prefs.edit().putString(cacheKey,data.toString()).putLong(cacheKey+":at",System.currentTimeMillis()).apply()
            incomingTrack=if(gatewayMusic)null else nativeDisplayMetadata(data)
            incomingArtistArtwork=data.str("musicDeezerArtistImg")
            acceptSmartBackground(data)
            incomingStart=if(gatewayMusic)0L else nativeEpoch(data.opt("musicStartTime")?:incomingTrack?.opt("startTime")?:incomingTrack?.opt("startedAt"))
            incomingTrack?.let{metadataHistory.accept(SyncTrack(it.str("titulo"),it.str("artista"),syncTrackStart(data, incomingStart),it,data.str("musicDeezerArtistImg").ifBlank{it.str("capa")}))}
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { if(station==null){failure = "Não foi possível carregar a emissora."; startup = false} }
    }
    LaunchedEffect(station?.ownerId) {
        val owner = station?.ownerId ?: return@LaunchedEffect
        startupStage = "preparando áudio"
        val startupAudio=audio.firstOrNull()
        if(startupAudio!=null && selected==null) {
            select(startupAudio,Screen.PROFILE,false)
            // Wait for real buffered media, bounded for live streams and slow networks.
            withTimeoutOrNull(3_000L) {
                while(playerError==null && player.bufferedPosition-player.currentPosition<10_000L) {
                    delay(100)
                }
            }
        }
        screen = Screen.PROFILE
        startupStage="sincronizando música no ar"
        if(NexoTvParity.enabled){
            withTimeoutOrNull(6000L){while(incomingTrack==null||lastMusicResponse<=0L)delay(100)}
        }
        // R16: warm authenticated data and the same Coil cache before releasing the splash.
        startupStage="preparando sua experiência"
        withTimeoutOrNull(9000L){
            while(restoringProfile)delay(80L)
            val user=account.str("id")
            suspend fun warm(task:suspend ()->Unit){try{task()}catch(e:CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoStartup",e.message.orEmpty())}}
            coroutineScope {
                val tasks=mutableListOf<kotlinx.coroutines.Deferred<Unit>>()
                if(user.isNotBlank()){
                    tasks+=async{warm{services.v25Chat(owner)}}
                }
                tasks+=async{warm{
                    val snapshot=incomingTrack
                    val urls=listOf(snapshot.str("capa"),incomingArtistArtwork).mapNotNull{safeImage(it)}.distinct()
                    for(url in urls)context.imageLoader.execute(ImageRequest.Builder(context).data(url).build())
                }}
                tasks+=async{warm{
                    val current=nativeCurrentProgram(payload)
                    val ids=current.strings("apresentadores_ids").ifEmpty{listOf(current.str("apresentador_id"))}
                    for(url in payload.rows("apresentadores").filter{it.str("id") in ids}.mapNotNull{safeImage(it.str("foto"))}.distinct())context.imageLoader.execute(ImageRequest.Builder(context).data(url).size(768,972).build())
                }}
                tasks+=async{warm{withTimeoutOrNull(5000L){while(historyLoading||historyFetchedAt==0L)delay(100L)};for(song in history.take(5))resolveHistoryCover(context,song,incomingTrack)}}
                tasks.awaitAll()
            }
        }
        startup = false
        delay(650)
        if(entryPending&&screen==Screen.PROFILE&&selected?.type=="audio_live"&&audioIntent&&!player.playWhenReady)resumeLive(true)
    }
    LaunchedEffect(station?.ownerId,foreground,forcePolling){
        val owner=station?.ownerId?:return@LaunchedEffect
        if(!foreground)return@LaunchedEffect
        val proof=MusicReadGuard()
        val wake=if(forcePolling)null else NativeMusicWake(api,owner)
        var waiting=0L;var errors=0;var expected:MusicEvent?=null;var expectedAt=0L;var previous:MusicEvent?=null
        var lastCall=0L;var gatewayEpoch=0L;var gatewayCursor=-1L
        try{while(true){
            val signal=if(wake!=null)wake.await(waiting)else{delay(waiting);null}
            val elapsed=android.os.SystemClock.elapsedRealtime()
            if(signal!=null){if(signal.reset){proof.reset();expected=null}else{expected=signal.event;expectedAt=elapsed}}
            if(wake!=null&&!wake.healthy()){proof.reset();expected=null;wake.reconnectIfNeeded()}
            val pause=(1000L-(elapsed-lastCall)).coerceAtLeast(0L);if(pause>0)delay(pause)
            lastCall=android.os.SystemClock.elapsedRealtime()
            try{
                musicReads++
                val data=api.nowPlaying(BuildConfig.STATION_SLUG)
                check(data.str("userId")==owner)
                if(gatewayMusic){
                    val epoch=data.str("epoch").toLong()
                    val cursor=data.str("cursor").toLongOrNull()
                    check(epoch>=gatewayEpoch && (epoch>gatewayEpoch||cursor==null||cursor>=gatewayCursor))
                    if(epoch!=gatewayEpoch||incomingTrack!=null&&(!data.optBoolean("available")||data.optJSONObject("musicData")==null)){
                        incomingTrack=null;incomingStart=0L;incomingArtistArtwork=""
                        metadataHistory=NativeSyncHistory();channelSync.clear();bindSync(selected);proof.reset();previous=null
                    }
                    if(epoch!=gatewayEpoch)gatewayCursor=-1L
                    gatewayEpoch=epoch;if(cursor!=null)gatewayCursor=cursor
                }
                liveResponseHasArtwork = data.has("musicDeezerArtistImg")
                acceptSmartBackground(data)
                lastMusicRtt=android.os.SystemClock.elapsedRealtime()-lastCall;lastMusicResponse=System.currentTimeMillis();errors=0
                val next=nativeDisplayMetadata(data)
                if(next!=null&&next.str("titulo").isNotBlank()){
                    val start=nativeEpoch(data.opt("musicStartTime")?:next.opt("startTime")?:next.opt("startedAt"))
                    val event=MusicEvent(next.str("titulo"),next.str("artista"),start)
                    if(start<=0L||incomingStart<=0L||start>=incomingStart||isNativeBreak(next)!=isNativeBreak(incomingTrack)){
                        if(previous!=null&&!event.matches(previous!!)){val verified=expected?.matches(event)==true&&android.os.SystemClock.elapsedRealtime()-expectedAt<=8000;proof.observe(verified);if(verified)verifiedWakes++;expected=null}else if(expected?.matches(event)==true){expected=null}
                        previous=event
                        if(incomingTrack?.toString()!=next.toString()||incomingStart!=start){incomingTrack=next;incomingStart=start;incomingArtistArtwork=""}
                        data.str("musicDeezerArtistImg").takeIf { it.isNotBlank() }?.let { incomingArtistArtwork = it }
                        metadataHistory.accept(SyncTrack(event.title,event.artist,syncTrackStart(data, start),next,incomingArtistArtwork))
                    }
                }
                if(expected!=null&&android.os.SystemClock.elapsedRealtime()-expectedAt>8000){expected=null;proof.reset()}
                val dur=incomingTrack?.optDouble("duracao",0.0)?:0.0
                val untilEnd=if(incomingStart>0&&dur>0)incomingStart+(dur*1000).toLong()-(api.serverNowMs() ?: System.currentTimeMillis())else Long.MIN_VALUE
                val critical=isNativeBreak(incomingTrack)||untilEnd<=15000L||expected!=null
                waiting=if(gatewayMusic&&wake?.healthy()==true&&!forcePolling&&!critical)15000L else proof.interval(wake?.healthy()==true&&!forcePolling,critical).coerceAtMost(2000L)
                if(waiting>2000L&&!gatewayMusic)waiting=waiting.coerceAtMost((untilEnd-15000L).coerceAtLeast(2000L))
                musicMode=if(waiting>2000)"Realtime + segurança ${waiting/1000}s" else if(wake?.healthy()==true)"Realtime + segurança 2s" else "Consulta 2s"
                android.util.Log.d("NexoMusicRead","mode=$musicMode calls=$musicReads confirmed=$verifiedWakes rtt=$lastMusicRtt")
            }catch(e:CancellationException){throw e}catch(_:Exception){proof.reset();expected=null;errors++;waiting=(2000L*(1L shl errors.coerceAtMost(3))).coerceAtMost(16000L);musicMode="Reconectando metadados"}
        }}finally{wake?.close()}
    }
    LaunchedEffect(foreground, incomingTrack.str("capa"), incomingArtistArtwork) {
        if (!foreground) return@LaunchedEffect
        val images = listOf(incomingTrack.str("capa") to 440, incomingArtistArtwork to 1920)
        for ((url, width) in images.distinctBy { it.first }) {
            safeImage(url)?.let {
                context.imageLoader.execute(ImageRequest.Builder(context).data(it).size(width).build())
            }
        }
    }
    // Warm the actual artist (not only the album cover) before entering Audio.
    val perfArtist=incomingTrack.str("artista")
    LaunchedEffect(station?.ownerId,perfArtist,foreground,catalogEpisode!=null,mosaic,ad!=null){
        if(foreground&&catalogEpisode==null&&!mosaic&&ad==null&&perfArtist.isNotBlank()&&!isNativeBreak(incomingTrack)){
            val approved=smartBackgrounds[nexoBackgroundKey(perfArtist)]?.images.orEmpty()
            try{R24SmartBackground.first(context,perfArtist,approved,false,setOf(incomingTrack.str("capa").substringBefore("?")))}catch(e:CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoPerformance","Artist warm failed",e)}
        }
    }
    LaunchedEffect(station?.ownerId,foreground,if(!liveResponseHasArtwork||incomingTrack.str("capa").isBlank())incomingTrack.str("titulo") else "") {
        // The upgraded fast path already supplies artwork. Keep refreshing
        // the other station fields at the existing periodic cadence.
        delay(1_000L)
        val owner=station?.ownerId?:return@LaunchedEffect
        if(!foreground)return@LaunchedEffect
        while(true){
            val title=incomingTrack.str("titulo");val artist=incomingTrack.str("artista");val start=incomingStart
            try{
                val full=api.stationPayload(BuildConfig.STATION_SLUG)
                if(full.str("userId")==owner){
                    val refreshed=StationBootstrap.fromJson(full)
                    if(station?.channels!=refreshed.channels){
                        station=refreshed
                        if(selected?.let{it !in refreshed.channels}==true){
                            pendingWatch=null;mosaic=false;player.stop();player.clearMediaItems();bindSync(null);selected=null
                        }
                    }
                    payload=full
                    acceptSmartBackground(full)
                    val current=full.optJSONObject("musicData")
                    val actualStart=nativeEpoch(full.opt("musicStartTime"))
                    val playableStart=syncTrackStart(full, actualStart)
                    if((!liveResponseHasArtwork||NexoTvParity.enabled&&incomingTrack.str("capa").isBlank()) && current.str("titulo")==title&&current.str("artista")==artist&&(start<=0||actualStart==start)){
                        if(NexoTvParity.enabled&&current.str("capa").isNotBlank()&&incomingTrack.str("capa").isBlank())incomingTrack=JSONObject(incomingTrack.toString()).put("capa",current.str("capa"))
                        val art = full.str("musicDeezerArtistImg").ifBlank { current.str("capa") }
                        metadataHistory.enrich(title, artist, playableStart, art)
                        incomingArtistArtwork = art
                    }
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){}
            delay(120_000L)
        }
    }
    LaunchedEffect(station?.ownerId) {
        val owner = station?.ownerId ?: return@LaunchedEffect
        campaignsReady=false;campaigns=emptyList()
        while (true) {
            try { val response=api.campaigns(owner);check(response.optJSONArray("campaigns")!=null);campaigns=response.rows("campaigns");campaignsReady=true;android.util.Log.i("NexoAds","campaigns="+campaigns.size+" home="+campaigns.flatMap{it.rows("media")}.count{it.str("placement")=="home_banner"}) }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { /* retain last successful list */ }
            delay(if(campaignsReady)60_000L else 5_000L)
        }
    }
    suspend fun refreshHistory(owner:String){
        if(historyLoading)return
        historyLoading=true;historyError=false
        try{val data=api.recentMusic(owner);check(data.optBoolean("ok"));history=deduplicateNativeHistory(data.rows("items")).distinctBy{listOf(it.str("dia").take(10),it.str("horario").take(5),it.str("musica").trim().lowercase(),it.str("artista").trim().lowercase())}.take(50);historyFetchedAt=System.currentTimeMillis();prefs.edit().putString("history_cache:"+owner,org.json.JSONArray(history).toString()).apply()}
        catch(e:CancellationException){throw e}catch(_:Exception){historyError=true}finally{historyLoading=false}
    }
    LaunchedEffect(station?.ownerId){
        val owner=station?.ownerId?:return@LaunchedEffect
        historyWarmFinished=false
        try{val key="history_cache:"+owner;runCatching{val cached=org.json.JSONArray(prefs.getString(key,"[]"));history=deduplicateNativeHistory((0 until cached.length()).mapNotNull{cached.optJSONObject(it)})};refreshHistory(owner)}finally{historyWarmFinished=true}
    }
    LaunchedEffect(panel,station?.ownerId){if(panel in listOf("history","search")){val owner=station?.ownerId?:return@LaunchedEffect;if(System.currentTimeMillis()-historyFetchedAt>60_000L)refreshHistory(owner)}}
    LaunchedEffect(selected?.id,foreground,mosaic){
        if(!foreground||mosaic||selected==null)return@LaunchedEffect
        delay(1500)
        val next=(audio+video).let{list->val i=list.indexOfFirst{it.id==selected?.id};if(i>=0&&list.size>1)list[(i+1)%list.size]else null}
        val host=next?.url?.let{android.net.Uri.parse(it).host}
        if(!host.isNullOrBlank())kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){runCatching{java.net.InetAddress.getAllByName(host)}}
    }
    LaunchedEffect(player,selected?.id,startup,ad,foreground,mosaic,playbackAttempt){
        if(startup||ad!=null||!foreground||mosaic||selected==null||youtubeVideoId(selected?.url.orEmpty())!=null)return@LaunchedEffect
        var position=player.currentPosition;var stalledAt=0L;var nextRetry=0L;var lastBuffered=player.totalBufferedDuration;var lastBufferGrowth=0L
        while(true){
            delay(1000)
            val now=android.os.SystemClock.elapsedRealtime();val current=player.currentPosition
            if(!liveRequested||smartQueue.isNotEmpty()||(!player.playWhenReady&&!(NexoTvParity.enabled&&selected?.type=="audio_live"))){stalledAt=0L;nextRetry=0L;recoveryCount=0;position=current;lastBuffered=player.totalBufferedDuration;lastBufferGrowth=now;continue}
            if(player.isPlaying&&(current>position+100||current<position-100)){stalledAt=0L;recoveryCount=0;nextRetry=0;playerError=null;lastBufferGrowth=now;lastBuffered=player.totalBufferedDuration}
            else{
                if(stalledAt==0L){stalledAt=now;lastBufferGrowth=now}
                val buffered=player.totalBufferedDuration
                if(buffered>lastBuffered+250L)lastBufferGrowth=now
                lastBuffered=buffered
                val fatal=player.playerError!=null||player.playbackState==Player.STATE_ENDED||player.playbackState==Player.STATE_IDLE
                val waiting=player.playbackState==Player.STATE_BUFFERING
                val audioRecovery=NexoTvParity.enabled&&selected?.type=="audio_live"
                val expired=fatal||(now-stalledAt>=35000L)||(waiting&&now-lastBufferGrowth>=(if(audioRecovery)8000L else 16000L))||(!waiting&&now-stalledAt>=(if(audioRecovery)6000L else 10000L))
                if(audioRecovery&&now-stalledAt>=2000L&&now-stalledAt<3000L)android.util.Log.d("NexoAudioRecovery","state="+player.playbackState+" buffered="+buffered+" requested="+player.playWhenReady)
                if(expired&&now>=nextRetry&&nativeNetworkAvailable(context)){
                    recoveryCount++;totalRecoveries++;nextRetry=now+(2000L*(1L shl recoveryCount.coerceAtMost(4))).coerceAtMost(30000L)
                    android.util.Log.w("NexoPlayback","SMART_RECOVERY="+recoveryCount)
                    val ch=selected?:continue
                    sync?.resetPlayback();syncEpoch=0L
                    // Prefer recovery of the existing MediaItem; hard reset only after a failed recovery.
                    if(recoveryCount==1&&player.mediaItemCount>0){
                        if(player.isCurrentMediaItemLive){player.seekToDefaultPosition();if(fatal)player.prepare()}
                        else {if(!fatal)player.stop();player.prepare()}
                    }else{player.stop();player.setMediaItem(liveItem(ch));player.prepare()}
                    player.playWhenReady=true;stalledAt=now;lastBufferGrowth=now;lastBuffered=player.totalBufferedDuration
                }else if(expired)playerError=if(nativeNetworkAvailable(context))"Reconectando ao sinal…" else "Sem conexão. Reconectando automaticamente…"
            };position=current
        }
    }
    LaunchedEffect(player, foreground, sync, station?.ownerId) {
        if (!foreground) {
            estimatedPlayback=false
            sync?.resetPlayback()
            syncEpoch = 0L
            syncStatus = SyncStatus()
            return@LaunchedEffect
        }
        while (true) {
            val state = sync
            if (state != null) {
                val window = playbackWindow()
                val position = player.currentPosition
                val pdt = window?.windowStartTimeMs?.takeIf { player.isCurrentMediaItemLive && it > 0 }?.plus(position)
                val result = state.resolve(api.serverNowMs(), position + (window?.positionInFirstPeriodMs ?: 0L), player.isPlaying, pdt, window?.uid)
                estimatedPlayback=result.status.estimated
                if(syncStatus.mode!=result.status.mode)android.util.Log.i("NexoSmartSync",result.status.mode)
                if(syncStatus!=result.status)syncStatus=result.status
                val resolvedEpoch=result.epoch?:0L
                if(syncEpoch!=resolvedEpoch)syncEpoch=resolvedEpoch
                // No fixed delay: preserve last valid display when the stream lacks evidence.
                val resolved=result.track
                if(resolved!=null&&(result.status.metadataConfirmed||result.status.estimated||track!=null)){
                    if(track?.toString()!=resolved.content.toString())track=resolved.content
                    artistArtwork=resolved.artwork
                    trackStart=resolved.start
                }
            }
            delay(if (player.isPlaying) 100L else if(state!=null)250L else 600L)
        }
    }
    LaunchedEffect(player,playing,fadeRequest,smartQueue.isNotEmpty(),selected?.type,mosaic){
        if(mosaic)return@LaunchedEffect
        if(selected?.type=="video_live"&&smartQueue.isEmpty()){player.volume=1f;return@LaunchedEffect}
        if(playing&&smartQueue.isEmpty()){
            val initial=player.volume.coerceIn(0f,1f)
            if(initial<1f)for(step in 1..20){player.volume=initial+(1f-initial)*step/20f;delay(50)}
        }
    }
    val watch = screen == Screen.AUDIO || screen == Screen.VIDEO
    val youtubeSelected=youtubeVideoId(selected?.url.orEmpty())!=null
    val actualPlaying=if(youtubeSelected)youtubePlaying else playing
    val actualBuffering=if(youtubeSelected)liveRequested&&!youtubePlaying&&playerError==null else buffering||(NexoTvParity.enabled&&selected?.type=="audio_live"&&liveRequested&&!playing&&ad==null&&smartQueue.isEmpty())
    val positivaSequentialBreak=NexoTvParity.enabled
    val positivaLockedBreak=false // R14: authoritative start and duration only
    val smartUrlsReview=remember(campaigns){campaigns.flatMap{it.rows("media")}.filter{it.str("placement")=="smart_break_video"&&it.str("url").startsWith("https://")}.map{it.str("url")}.distinct().sorted()}
    var smartVerifiedReview by remember(station?.ownerId){mutableStateOf<Map<String,Long>>(emptyMap())}
    LaunchedEffect(smartUrlsReview,foreground,station?.ownerId){
        if(NexoTvParity.enabled&&foreground){
            smartVerifiedReview=smartVerifiedReview.filterKeys{it in smartUrlsReview}
            val cache=context.getSharedPreferences("nexo_smart_actual_duration_v1",0)
            while(true){
                for(url in smartUrlsReview){
                    if(smartVerifiedReview.containsKey(url))continue
                    val saved=cache.getLong(url,0L)
                    val duration=if(saved in 1L..3600000L)saved else kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){
                        val probe=android.media.MediaMetadataRetriever()
                        try{probe.setDataSource(url,emptyMap<String,String>());probe.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0L}catch(_:Exception){0L}finally{runCatching{probe.release()}}
                    }
                    if(duration in 1L..3600000L){smartVerifiedReview=smartVerifiedReview+(url to duration);cache.edit().putLong(url,duration).apply()}
                    delay(100L)
                }
                delay(30000L)
            }
        }
    }
    val sourceBreak=watch&&!youtubeSelected&&isNativeBreak(incomingTrack)
    val breakStart=incomingTrack?.optLong("nexoV32BreakStart",0L)?.takeIf{it>0L}?:if(positivaSequentialBreak)0L else incomingStart
    val breakDuration=if(positivaLockedBreak)smartWindow!!.duration else incomingTrack?.optDouble("nexoV32BreakDuration",Double.NaN)?.takeIf{it.isFinite()&&it>0.0}
        ?:incomingTrack?.optDouble("duracao",0.0)?:0.0
    val breakId=if(sourceBreak&&breakStart>0L)station?.ownerId.orEmpty()+":"+breakStart else ""
    // V32: independent, monotonic countdown from the automation snapshot. Never
    // estimate the station's interval from the ad playlist or the delayed stream.
    fun finishSmartBreak(reason:String,completed:Boolean){
        val hadBreak=smartQueue.isNotEmpty()
        if(completed&&hadBreak&&smartAttempt.isNotBlank())smartCompletedBreak=smartAttempt
        smartQueue=emptyList();smartLatched=false;smartDeadline=0L;smartWindow=null
        smartRemaining=0L;smartProgress=0f
        android.util.Log.i("NexoSmartBreak","V32 finish=$reason active=$hadBreak")
        if(hadBreak&&watch&&!mosaic&&!youtubeSelected&&liveRequested&&foreground&&selected?.id==smartBreakChannel){
            if(player.mediaItemCount==0)selected?.let{player.setMediaItem(liveItem(it));player.prepare()}
            // The live stream stays prepared and muted during ads. Explicitly
            // restore play intent; existing recovery handles a failed decoder.
            resumeLive(true)
            if(player.isPlaying&&selected?.type=="video_live")player.volume=1f
            else{player.volume=0f;fadeRequest++}
        }
        smartBreakChannel=""
    }
    LaunchedEffect(watch,sourceBreak,breakId,breakStart,breakDuration,incomingTrack==null,isNativeBreak(incomingTrack),ad,campaigns,liveRequested,foreground,mosaic,selected?.id,youtubeSelected){
        if(positivaSequentialBreak){
            // Preserve the official interval independently of channel navigation and decoder events.
            val snapshot=incomingTrack
            if(snapshot!=null&&!isNativeBreak(snapshot)){
                if(smartQueue.isNotEmpty())finishSmartBreak("automation_end",true)
                smartWindow=null;smartDeadline=0L;smartAttempt="";smartCompletedBreak=""
                return@LaunchedEffect
            }
            if(!watch||mosaic||youtubeSelected||!liveRequested){
                val saved=smartWindow
                if(smartQueue.isNotEmpty())finishSmartBreak("channel_or_pause",false)
                smartWindow=saved;smartDeadline=saved?.deadline?:0L
                return@LaunchedEffect
            }
            if(!foreground)return@LaunchedEffect
            var lastAttempt=-5000L
            android.util.Log.i("NexoSmartBreak","R02 source start=$breakStart duration=$breakDuration server=${api.serverNowMs()} sourceBreak=$sourceBreak")
            while(true){
                val now=android.os.SystemClock.elapsedRealtime()
                val previousWindow=smartWindow
                val resolved=PositivaBreakTimeline.resolve(previousWindow,breakStart,breakDuration,api.serverNowMs(),now)
                if(resolved!=null){
                    if(previousWindow?.start!=resolved.start){
                        if(smartQueue.isNotEmpty())finishSmartBreak("new_interval",true)
                        smartCompletedBreak=""
                        android.util.Log.i("NexoSmartBreak","R02 interval start=${resolved.start} duration=${resolved.duration} remaining=${resolved.timing(now).second}")
                    }
                    smartWindow=resolved;smartDeadline=resolved.deadline
                    val timing=resolved.timing(now)
                    smartRemaining=timing.second;smartProgress=timing.first
                    val sessionId=station?.ownerId.orEmpty()+":"+resolved.start
                    if(timing.second==0L){
                        if(smartQueue.isNotEmpty())finishSmartBreak("deadline",true)
                        smartWindow=resolved;smartDeadline=resolved.deadline;smartCompletedBreak=sessionId
                        return@LaunchedEffect
                    }
                    if(smartQueue.isEmpty()&&smartCompletedBreak!=sessionId&&now-lastAttempt>=5000L){
                        lastAttempt=now
                        val candidates=smartMediaFor(resolved.start)
                        val queue=candidates.map{m->
                            val actual=smartVerifiedReview[m.str("url")]
                            if(actual!=null)JSONObject(m.toString()).put("duration",actual/1000.0) else m
                        }
                        if(queue.isNotEmpty()){
                            if(ad!=null&&resumeAfterAd){ad=null;adEnding=false;adFromHome=false;activeAdPlacement="";resumeLive(true)}
                            smartBreakEpoch=resolved.start
                            smartTimelineDurations=nexoV20Durations(queue)
                            // Slot arithmetic is ONLY for joining a break, never for ending a playing clip.
                            val slot=PositivaBreakTimeline.entry(smartTimelineDurations,resolved,android.os.SystemClock.elapsedRealtime())
                            smartIndex=slot?.index?:0;smartSlot=slot?.ordinal?:0L;positivaInitialSeek=slot?.offsetMs?:0L
                            smartAttempt=sessionId;smartBreakChannel=selected?.id.orEmpty();smartLatched=true
                            smartFailures=0;positivaPlayedSerial=-1;smartSerial++
                            player.volume=0f;smartQueue=queue
                            android.util.Log.i("NexoSmartBreak","R02 join index=$smartIndex seek=$positivaInitialSeek remaining=${resolved.timing(android.os.SystemClock.elapsedRealtime()).second} verified=${candidates.count{smartVerifiedReview.containsKey(it.str("url"))}}/${queue.size}")
                        }
                    }
                }
                delay(250L)
            }
        }
        if(!watch||mosaic||youtubeSelected||!liveRequested){
            if(smartQueue.isNotEmpty())finishSmartBreak("channel_or_pause",false)
            smartWindow=null;smartDeadline=0L;smartAttempt="";return@LaunchedEffect
        }
        if(!sourceBreak||(positivaSequentialBreak&&breakId.isBlank())){
            if(smartQueue.isNotEmpty())finishSmartBreak("automation_end",true)
            smartWindow=null;smartDeadline=0L;smartAttempt="";return@LaunchedEffect
        }
        if(!foreground)return@LaunchedEffect
        if(smartQueue.isNotEmpty()&&breakId.isNotBlank()&&smartAttempt!=breakId)finishSmartBreak("new_interval",true)
        if(breakId.isNotBlank()&&breakId==smartCompletedBreak)return@LaunchedEffect
        if(smartWindow?.start!=breakStart&&breakId.isNotBlank()){smartWindow=null;smartDeadline=0L}
        var lastAttemptAt=-5000L
        while(true){
            val elapsed=android.os.SystemClock.elapsedRealtime()
            val current=smartWindow
            if(breakId.isNotBlank()&&breakDuration.isFinite()&&breakDuration>0.0&&
                (current==null||current.start!=breakStart||current.duration!=breakDuration)){
                // A corrected duration for this same interval updates its deadline.
                val officialNow=api.serverNowMs()?:if(positivaSequentialBreak){delay(250L);continue}else System.currentTimeMillis()
                val next=V32BreakWindow.create(breakStart,breakDuration,officialNow,elapsed)
                if(next!=null){smartWindow=next;smartDeadline=next.deadline}
            }
            val window=smartWindow
            if(window!=null){
                val timing=window.timing(elapsed)
                smartRemaining=timing.second;smartProgress=timing.first
                if(timing.second==0L){
                    if(breakId.isNotBlank())smartCompletedBreak=breakId
                    else if(smartAttempt.isNotBlank())smartCompletedBreak=smartAttempt
                    finishSmartBreak("deadline",true);return@LaunchedEffect
                }
                if(smartQueue.isEmpty()&&breakId.isNotBlank()&&breakId!=smartCompletedBreak&&elapsed-lastAttemptAt>=5000L){
                    lastAttemptAt=elapsed
                    val candidates=smartMediaFor(window.start)
                    val queue=if(positivaSequentialBreak){if(candidates.any{smartVerifiedReview[it.str("url")]==null})emptyList() else candidates.map{m->val actual=smartVerifiedReview.getValue(m.str("url"))/1000.0;if(kotlin.math.abs(m.optDouble("duration",0.0)-actual)>1.0)android.util.Log.w("NexoSmartBreak","Duração de mídia cadastrada divergente; usando duração real: "+actual);JSONObject(m.toString()).put("duration",actual)}}else candidates
                    if(queue.isNotEmpty()){
                        if(ad!=null&&resumeAfterAd){ad=null;adEnding=false;adFromHome=false;activeAdPlacement="";resumeLive(true)}
                        smartInitialRemaining=timing.second;smartInitialProgress=timing.first
                        smartElapsedOrigin=(window.duration*timing.first*1000.0).toLong().coerceAtLeast(0L)
                        smartClockOrigin=elapsed;smartBreakEpoch=window.start
                        smartBreakEpoch=window.start;smartTimelineDurations=nexoV20Durations(queue);val slot=smartPosition();
                        if(positivaSequentialBreak&&slot==null){delay(250L);continue};smartSlot=slot?.ordinal?:-1L
                        smartAttempt=breakId;smartBreakChannel=selected?.id.orEmpty();smartLatched=true;smartIndex=slot?.index?:0;smartFailures=0;smartSerial++
                        player.volume=0f;smartQueue=queue
                        android.util.Log.i("NexoSmartBreak","V32 start=$breakId duration=${window.duration} remaining=${timing.second}")
                    }
                }
                if(smartQueue.isNotEmpty()){
                    val next=smartPosition();if(next!=null&&next.ordinal!=smartSlot){smartSlot=next.ordinal;smartIndex=next.index;smartSerial++}
                }
            }
            // With no authoritative start/duration, keep the live signal, rather
            // than opening an ad overlay with an invented 00:00 deadline.
            delay(250L)
        }
    }
    LaunchedEffect(smartQueue.isNotEmpty(),mosaic){
        if(mosaic)return@LaunchedEffect
        if(smartQueue.isEmpty()){if(player.isPlaying){player.volume=0f;fadeRequest++}else player.volume=1f}
    }
    LaunchedEffect(screen,if(screen in listOf(Screen.AUDIO,Screen.VIDEO)&&panel=="chat"&&panelPinned)0 else activity,interaction,notice,panel,panelPinned,liveRequested,scheduleOpening,interactionReturn,videoTrayFocused,controlsWake) {

        if(!controls&&activity==v27SuppressVideoWake)return@LaunchedEffect
        if(watch&&(interaction||panel in listOf("lyrics","chat","poll","weather","history","battle","schedule")))return@LaunchedEffect
        if((interaction||panel!=null)&&!controls)return@LaunchedEffect
        if(watch&&panel=="chat"&&panelPinned){
            if(controls){delay(if(screen==Screen.VIDEO)3000L else 8000L);controls=false}
            return@LaunchedEffect
        }
        controls = true
        if (watch && !videoTrayFocused && !scheduleOpening && !interaction && notice == null && (panel == null || panelPinned) && (screen == Screen.AUDIO || liveRequested)) {
            delay(if(screen==Screen.VIDEO)3000L else 8000L)
            controls = false
        }
    }
    val promptEligible=watch&&!(screen==Screen.VIDEO&&(youtubeVideoId(selected?.url.orEmpty())!=null||selected?.name?.let{it.contains("cast",true)||it.contains("podcast",true)}==true))&&!startup&&!controls&&!mosaic&&ad==null&&smartQueue.isEmpty()&&liveRequested&&playerError==null&&panel==null&&!interaction&&notice==null
    val rawVideoPrompt by rememberVideoPrompt(promptEligible,interaction||panel!=null)
    val videoPrompt=promptEligible&&rawVideoPrompt
    val r21VideoTrackWindow by rememberR21VideoTrackWindow(screen==Screen.VIDEO,selected?.id)
    var handledInteractionKey by remember{mutableIntStateOf(interactionKey)}
    LaunchedEffect(interactionKey){if(interactionKey!=handledInteractionKey){handledInteractionKey=interactionKey;if(watch&&!mosaic&&ad==null&&panel==null&&notice==null){compactInteraction14=true;v27SuppressVideoWake=activity;controls=false;interaction=true}}}
    LaunchedEffect(interaction,panel,screen){if(!watch||(!interaction&&panel==null))compactInteraction14=false}
    SideEffect { val compact=!mosaic && watch && ad==null && !controls && !interaction && notice == null && panel == null;val navigating=watch&&!mosaic&&notice==null&&(interaction||panel in listOf("lyrics","chat","poll","weather","history","battle"));onHidden(compact,compact&&videoPrompt,navigating) }
    LaunchedEffect(screen,controls,panel,interaction){if(screen !in listOf(Screen.VIDEO,Screen.AUDIO)||!controls||panel!=null||interaction)videoTrayFocused=false}
    LaunchedEffect(account.str("id"),panel){if(account.str("id").isBlank()&&panel in setOf("chat","poll","weather","cep","history","battle")){closePanel()}}
    val chrome by animateFloatAsState(if(controls || (!compactInteraction14&&panel in listOf("lyrics","poll","weather","history","battle"))) 1f else 0f, tween(350),label="watchChrome")
    val data = payload
    var programMinute by remember{mutableStateOf(java.time.Instant.ofEpochMilli(api.serverNowMs()?:System.currentTimeMillis()).atZone(brasilia).withSecond(0).withNano(0))}
    LaunchedEffect(foreground,station?.ownerId){if(foreground)while(true){val now=api.serverNowMs()?:System.currentTimeMillis();programMinute=java.time.Instant.ofEpochMilli(now).atZone(brasilia).withSecond(0).withNano(0);delay(1000L)}}
    val currentProgram=remember(data,programMinute){nativeCurrentProgram(data,programMinute)}
    val currentPresenter=remember(data,currentProgram){val ids=currentProgram.strings("apresentadores_ids").ifEmpty{listOf(currentProgram.str("apresentador_id"))};data.rows("apresentadores").firstOrNull{it.str("id") in ids}?:data?.optJSONObject("currentPresenter")}
    LaunchedEffect(station?.ownerId,currentProgram.str("id")) {
        sponsorUrls = emptyList()
        val owner=station?.ownerId ?: return@LaunchedEffect
        val id=currentProgram.str("id").takeIf{it.isNotBlank()} ?: return@LaunchedEffect
        while(true) {
            try {
                val now=ZonedDateTime.now(brasilia)
                val day=now.format(DateTimeFormatter.ofPattern("EEEE",Locale("pt","BR"))).replace("-feira","").replaceFirstChar{it.titlecase()}
                val data=api.sponsors(owner,now.toLocalDate().toString(),day,now.format(DateTimeFormatter.ofPattern("HH:mm")))
                if(data.optBoolean("ok") && data.optJSONObject("currentProgram").str("id")==id) {
                    sponsorUrls=data.rows("sponsorLogos").mapNotNull { row ->
                        val url=row.str("logo_url")
                        when {
                            url.contains("default-sponsor-logo.png")->null
                            url.startsWith("/")&&!url.startsWith("//")->"https://housemix.nexobrasil.net"+url
                            else->safeImage(url)
                        }
                    }.distinct()
                }
            } catch(e:CancellationException){throw e} catch(_:Exception){}
            delay(60_000)
        }
    }
    LaunchedEffect(station?.ownerId,location) {
        val owner=station?.ownerId ?: return@LaunchedEffect
        val key="forecast:"+owner+":"+(location?.toString()?:"station")
        forecast=runCatching{JSONObject(prefs.getString(key,"").orEmpty())}.getOrNull()?.takeIf{System.currentTimeMillis()-prefs.getLong(key+":at",0) in 0L..1800000L}
        weather=forecast?.optJSONObject("current")
        var failures=0
        while(true){
            try {
                val response=api.weather(owner,location)
                val fresh=response.optJSONObject("data")
                check(response.optBoolean("ok") && fresh!=null && fresh.optJSONObject("current")!=null && fresh.optJSONObject("daily")!=null){response.str("error").ifBlank{"Dados meteorológicos incompletos"}}
                forecast=fresh;weather=fresh?.optJSONObject("current");failures=0
                prefs.edit().putString(key,fresh.toString()).putLong(key+":at",System.currentTimeMillis()).apply()
            }catch(e:CancellationException){throw e}catch(e:Exception){failures++;android.util.Log.w("NexoWeather",e.message.orEmpty());if(System.currentTimeMillis()-prefs.getLong(key+":at",0)>1800000L){forecast=null;weather=null}}
            delay(if(failures==0)300_000L else if(failures==1)30_000L else 300_000L)
        }
    }
    LaunchedEffect(sponsorUrls){sponsorUrls.forEach{url->if(safeImage(url)!=null)context.imageLoader.enqueue(ImageRequest.Builder(context).data(url).size(300,300).build())}}
    var sponsorIndex by remember(sponsorUrls){mutableIntStateOf(0)}
    LaunchedEffect(sponsorUrls){if(sponsorUrls.size>1)while(true){delay(4000);sponsorIndex=(sponsorIndex+1)%sponsorUrls.size}}

    val stationDate = programMinute.toLocalDate().toString()
    // Existing House Mix placement. Never show an ad during automatic buffering.
    val pauseAdImage=remember(campaigns,stationDate,currentProgram.str("id")){
        campaigns.filter{it.str("start_date")<=stationDate&&it.str("end_date")>=stationDate&&(it.strings("program_ids").isEmpty()||currentProgram.str("id") in it.strings("program_ids"))}
            .sortedBy{it.str("id")}.flatMap{it.rows("media")}.filter{it.str("placement")=="pause_ads"}.mapNotNull{safeImage(it.str("url"))}.firstOrNull()
    }
    LaunchedEffect(pauseAdImage){pauseAdImage?.takeUnless{nativePauseIsVideo(it)}?.let{context.imageLoader.enqueue(ImageRequest.Builder(context).data(it).size(1920,1080).build())}}
    val pauseAdVisible=pauseAdsRequested&&watch&&!mosaic&&!liveRequested&&foreground&&ad==null&&smartQueue.isEmpty()&&pauseAdImage!=null
    val banners = remember(campaigns,currentProgram?.str("id"),stationDate) {
        campaigns.filter { it.str("start_date") <= stationDate && it.str("end_date") >= stationDate &&
            (it.strings("program_ids").isEmpty() || currentProgram?.str("id") in it.strings("program_ids")) }
            .sortedBy{it.str("id")}.flatMap { it.rows("media") }.filter { it.str("placement") == "home_banner" && safeImage(it.str("url"))!=null }
    }
    val eligibleInteractionAds=remember(campaigns,stationDate,currentProgram.str("id")){nativeInteractionAds(campaigns,stationDate,currentProgram.str("id"))}
    // A single inventory and rotation for all interaction panels.
    val historyAd:JSONObject?=null
    val panelAds=eligibleInteractionAds["lyrics_ads"].orEmpty()
    val panelAdIdentity=panelAds.map{it.str("url")+"|"+it.str("link")}
    var panelAdIndex by remember(panelAdIdentity){mutableIntStateOf(0)}
    LaunchedEffect(panelAdIdentity){if(panelAds.size>1)while(true){delay(300000L);panelAdIndex=(panelAdIndex+1)%panelAds.size}}
    val panelAd=panelAds.getOrNull(panelAdIndex)
    val interactionPreload=eligibleInteractionAds.values.flatten().mapNotNull{safeImage(it.str("url"))}.distinct().take(10)
    LaunchedEffect(interactionPreload){for(url in interactionPreload)context.imageLoader.enqueue(ImageRequest.Builder(context).data(url).size(600,240).build())}
    val backgroundAds=campaigns.filter{it.str("start_date")<=stationDate&&it.str("end_date")>=stationDate&&(it.strings("program_ids").isEmpty()||currentProgram.str("id") in it.strings("program_ids"))}.flatMap{it.rows("media")}.filter{it.str("placement")=="background_ads"}
    val bannerIdentity=banners.map{it.str("url")+"|"+it.str("link")}
    LaunchedEffect(bannerIdentity,campaignsReady){if(campaignsReady)android.util.Log.i("NexoAds","eligible home banners="+banners.size+" history="+(historyAd!=null))}
    LaunchedEffect(bannerIdentity){for(media in banners.take(4)){val url=safeImage(media.str("url"))?:continue;context.imageLoader.enqueue(ImageRequest.Builder(context).data(url).size(1120,280).build())}}
    var bannerIndex by remember(bannerIdentity) { mutableIntStateOf(0) }
    var bannerQr by remember { mutableStateOf(false) }
    LaunchedEffect(bannerIdentity,bannerQr) { if (!bannerQr&&banners.size>1) while(true) { delay(300000); bannerIndex=(bannerIndex+1)%banners.size } }
    val bannerCampaign=banners.getOrNull(bannerIndex).str("localCampaignId")
    val trackHomeAd:(String)->Unit={ event ->
        if(foreground&&bannerCampaign.isNotBlank())scope.launch { services.reportHomeAd(bannerCampaign,event) }
    }
    val homeAdBlocked by rememberUpdatedState(interaction||panel!=null||notice!=null)
    val latestBackgroundAds by rememberUpdatedState(backgroundAds.map{it.str("url")}.filter{safeImage(it)!=null}.distinct())
    var visibleBackgroundAd by remember { mutableStateOf("") }
    var backgroundAdEndsAt by remember { mutableLongStateOf(0L) }
    val sharedHomeSurface=screen==Screen.HOME
    LaunchedEffect(sharedHomeSurface,entryPending,station?.ownerId) {
        visibleBackgroundAd="";backgroundAdEndsAt=0L
        if(!sharedHomeSurface||entryPending)return@LaunchedEffect
        var index=0
        while(true){
            delay(if(index==0)180_000L else (180_000L-HOME_BACKGROUND_AD_MS).coerceAtLeast(0L))
            while(latestBackgroundAds.isEmpty()||homeAdBlocked)delay(1000)
            val pool=latestBackgroundAds
            val candidate=pool[index%pool.size]
            val decoded=try{context.imageLoader.execute(ImageRequest.Builder(context).data(candidate).build())}catch(e:CancellationException){throw e}catch(_:Exception){null}
            if(decoded !is coil.request.SuccessResult||candidate !in latestBackgroundAds||homeAdBlocked){index++;continue}
            backgroundAdEndsAt=android.os.SystemClock.elapsedRealtime()+HOME_BACKGROUND_AD_MS
            visibleBackgroundAd=candidate
            index++
            delay(HOME_BACKGROUND_AD_MS)
            visibleBackgroundAd="";backgroundAdEndsAt=0L
        }
    }
    val lyricsTrack=track?.takeIf{it.str("titulo").isNotBlank()&&it.str("artista").isNotBlank()}?:incomingTrack?.takeIf{it.str("titulo").isNotBlank()&&it.str("artista").isNotBlank()}?:nativeDisplayMetadata(payload)
    val lyricsRequested=panel=="lyrics"||interaction
    LaunchedEffect(lyricsRequested,lyricsTrack.str("titulo"),lyricsTrack.str("artista"),foreground) {
        if(lyricsRequested&&foreground){
            lyrics=null
            try {
                if(panel!="lyrics")delay(400L)
                lyrics=if(isNativeBreak(lyricsTrack))R20Lyrics.NOT_FOUND else api.lyrics(lyricsTrack.str("titulo"),lyricsTrack.str("artista"),lyricsTrack?.optInt("duracao",0)?:0)
            } catch(e:CancellationException){throw e} catch(_:Exception){lyrics="Não foi possível consultar a letra. Tente novamente."}
        }
    }
    val onChannel: (Int)->Unit = {
        val destination=if(screen==Screen.AUDIO)Screen.VIDEO else Screen.AUDIO
        val ch=if(destination==Screen.AUDIO)audio.firstOrNull() else video.firstOrNull{!it.name.contains("cast",true)&&!it.name.contains("podcast",true)}?:video.firstOrNull()
        if(ch==null)notice="Canal indisponível" else {
            if(destination==Screen.AUDIO)audioIntent=true
            transition{select(ch,destination,true)}
        }
    }
    val watchChannel=selected?.id.orEmpty()
    val watchAdsAllowed=foreground&&watch&&!mosaic&&!startup&&ad==null&&smartQueue.isEmpty()&&
        !pauseAdVisible&&panel==null&&!interaction&&notice==null
    var watchPlayed by remember(watchChannel,watch){mutableStateOf(false)}
    var splashAdShown by remember(watchChannel,watch){mutableStateOf(false)}
    var splashSponsor by remember(watchChannel,watch){mutableStateOf<JSONObject?>(null)}
    val splashCandidate=remember(campaigns,stationDate,currentProgram.str("id"),watchChannel){
        nativeVisualAd(campaigns,"splash_sponsor",stationDate,currentProgram.str("id"),System.currentTimeMillis())
    }
    LaunchedEffect(watchChannel,watch,actualPlaying){if(actualPlaying&&watch)watchPlayed=true}
    val mayShowSplash=watchAdsAllowed&&actualBuffering&&!actualPlaying&&!watchPlayed&&liveRequested
    LaunchedEffect(watchChannel,mayShowSplash,splashCandidate){
        if(!mayShowSplash){splashSponsor=null;return@LaunchedEffect}
        if(!splashAdShown&&splashCandidate!=null){
            splashAdShown=true;splashSponsor=splashCandidate
            delay(3000L);splashSponsor=null
        }
    }
    val visualAd=rememberNativeVisualAd(campaigns,stationDate,currentProgram.str("id"),watchChannel,
        watchAdsAllowed&&screen==Screen.AUDIO&&actualPlaying&&!actualBuffering)
    val adsByCreative=remember(campaigns,stationDate,currentProgram.str("id")){
        campaigns.filter{it.str("start_date")<=stationDate&&it.str("end_date")>=stationDate&&
            (it.strings("program_ids").isEmpty()||currentProgram.str("id") in it.strings("program_ids"))}
            .sortedByDescending{it.str("id")}.flatMap{it.rows("media")}
            .filter{it.str("localCampaignId").isNotBlank()}
            .flatMap{media->listOf(
                (media.str("placement") to media.str("url")) to media,
                (media.str("placement") to media.str("localCampaignId")) to media
            )}.toMap()
    }
    val currentAdInventory by rememberUpdatedState(adsByCreative)
    val adsForeground by rememberUpdatedState(foreground)
    val staticAdMetric:(String,String,String)->Unit=remember(services,scope){ {placement,url,event->
        val campaign=currentAdInventory[placement to url]?.str("localCampaignId").orEmpty()
        if(adsForeground&&campaign.isNotBlank())scope.launch { services.reportHomeAd(campaign,event,placement) }
    }
    }
    CompositionLocalProvider(LocalNativeAdMetric provides staticAdMetric){
    Box(Modifier.fillMaxSize()) {
    if(!startup && smartQueue.isEmpty()) NativeRewardHost(services,station?.ownerId,account,screen,selectedProfileId,operationScope=scope){ NativeLayout(
        screen=if(ad!=null&&adFromHome)Screen.HOME else screen, inputSerial=activity, station=station, stationName=stationName, payload=data, track=track, incomingDisplayTrack=incomingTrack,adOverlay=ad!=null,pauseAdOpen=pauseAdVisible||catalogEpisode!=null,adEnding=adEnding,catalogProfile=selectedProfileId,catalogPlaying=catalogEpisode!=null,onCatalogEpisode={episode->if(catalogEpisode==null){catalogResumeLive=liveRequested;liveRequested=false;player.pause();player.stop();catalogEpisode=episode.put("v23Auto",episode.optJSONArray("v23Playlist")!=null)}},onExitApp={liveRequested=false;player.pause();player.stop();val a=context as? android.app.Activity;a?.moveTaskToBack(true);a?.finishAffinity();a?.finishAndRemoveTask()},
        program=currentProgram,presenter=currentPresenter,artistArtwork=artistArtwork,smartBackgrounds=smartBackgrounds,backgroundAd=visibleBackgroundAd.takeIf{sharedHomeSurface&&it in latestBackgroundAds}.orEmpty(),bannerLink=banners.getOrNull(bannerIndex).takeIf{it?.optBoolean("clickable")==true}.str("link"),bannerQr=bannerQr,onBannerQr={if(it&&!bannerQr)trackHomeAd("qr_open");bannerQr=it},onBannerImpression={trackHomeAd("impression")},visualAd=visualAd,splashSponsor=splashSponsor.takeIf{mayShowSplash},player=player,playing=actualPlaying,buffering=actualBuffering,
        failure=failure,playerError=playerError,controls=controls,chrome=chrome,interaction=interaction,videoPrompt=videoPrompt,r21VideoTrackWindow=r21VideoTrackWindow,youtubeRequested=liveRequested&&foreground,onYoutubePlaying={youtubePlaying=it},onYoutubeError={playerError=it},
        banner=banners.getOrNull(bannerIndex).str("url"),historyAd=historyAd,panelAd=panelAd,chatAds=eligibleInteractionAds["chat_ads"].orEmpty(),backgroundAdEndsAt=backgroundAdEndsAt,sponsor=sponsorUrls.getOrNull(sponsorIndex),weather=weather,history=history,historyLoading=historyLoading,historyError=historyError,
        notice=notice,video=video,selected=selected, onRetry={retry++},onToggle=::toggle,onBack=::animatedBack,leavingScreen=leavingScreen,onVideoTrayFocus={videoTrayFocused=it},onSmartChatFocus={smartChatFocused=it},onChatShowControls={if(!compactInteraction14){v27SuppressVideoWake=-1;controls=true;controlsWake++}},chatKeepAlive=panel=="chat"||suspendedPin=="chat",
        profileLoading=restoringProfile||(account!=null&&station?.ownerId!=null&&!profileFetched&&listenerProfile==null), entryPending=entryPending, guestName=displayProfileName, guestAvatar=guestAvatar, displayAvatar=displayAvatar, mainProfileName=mainProfileName, mainAvatar=mainAvatar, listenerProfile=listenerProfile, onListenerProfile={listenerProfile=it}, onSelectProfile={selectedProfileId=it},
        spectrum=spectrum, panel=panel,panelPinned=panelPinned,onPin={if(panel=="chat"){panelPinned=true;suspendedPin=null}else{panelPinned=!panelPinned;suspendedPin=null;if(screen!=Screen.VIDEO&&!compactInteraction14)controls=true}},forecast=forecast,lyrics=lyrics,cep=cep,api=api,services=services,account=account,
        onAccount={account=it;restorePinnedPanel()},onLogout={scope.launch{try{services.logout();account=null}catch(e:CancellationException){throw e}catch(_:Exception){notice="Não foi possível encerrar a sessão."}}},
        scheduleOpening=scheduleOpening,interactionReturn=interactionReturn,channelOpening=pendingWatch?.second,syncStatus=syncStatus,
        onPanel={next ->
            if(account.str("id").isBlank() && next in setOf("chat","poll","weather","cep","history","battle")) {
                interaction=false;notice=NEXO_V8_LOGIN;controls=true
            } else if(next==null) {
                closePanel()
            } else if(panel=="chat" && panelPinned && next!="chat") {
                val wasInteraction=interaction
                suspendedPin="chat";panelPinned=false;panel=null;interaction=false
                scope.launch {
                    delay(240L)
                    if(panel==null && suspendedPin=="chat") {
                        panel=next;fromInteraction=wasInteraction
                        if(next=="schedule") scheduleOpening=false
                    }
                }
            } else {
                if(next in listOf("schedule","search","cep","pair")) showTemporaryPanel(next)
                else {
                    if(next!=panel) { panelPinned=false;suspendedPin=null }
                    panel=next
                }
                fromInteraction=interaction;interaction=false
                if(next=="schedule") {scheduleOpening=false;controls=true}
                if(next in listOf("lyrics","chat","poll","weather","history","battle")&&!compactInteraction14) controls=true
            }
        },onCepSaved={digits,loc -> prefs.edit().putString("cep",digits).putString("location",loc.toString()).apply();cep=digits;location=loc;restorePinnedPanel()},
        onGuestSave={name,avatar -> guestName=name;guestAvatar=avatar},
        onMyArea={openPage(Screen.PROFILE);directMyArea=true},directMyArea=directMyArea,directAreaProfileId=selectedProfileId,
         onProfileContinue={transition{
            if(entryPending) {
                entryPending=false
                screen=Screen.HOME
                if(selected?.type=="audio_live"){if(player.mediaItemCount==0||player.playbackState==Player.STATE_IDLE||player.playbackState==Player.STATE_ENDED||player.playerError!=null){resumeLive(audioIntent)}else if(player.playWhenReady!=audioIntent){resumeLive(audioIntent)}} else audio.firstOrNull()?.let{select(it,Screen.HOME,audioIntent)}
            } else screen=returnScreen
        }},
        onOpen={destination ->
            if(account.str("id").isBlank()&&destination in listOf(Screen.CATALOG,Screen.HISTORY)){notice=NEXO_V8_LOGIN;controls=true}else {
            val navigate:()->Unit={when(destination) {
                Screen.HOME -> home()
                Screen.AUDIO -> { if(audio.isEmpty()) notice="Canal de áudio indisponível" else select(audio.first(),Screen.AUDIO,audioIntent) }
                Screen.VIDEO -> { if(video.isEmpty()) notice="Canal de vídeo indisponível" else { if(selected?.type=="audio_live") audioIntent=player.playWhenReady; select(video.first(),Screen.VIDEO) } }
                Screen.SEARCH -> { fromInteraction=false;showTemporaryPanel("search");interaction=false }
                Screen.SCHEDULE -> { if(!scheduleOpening)scheduleOpening=true }
                Screen.HISTORY -> { if(panel!="history"){panelPinned=false;suspendedPin=null};panel="history";interaction=false }
                else -> openPage(destination)
            }}
            if(destination in listOf(Screen.HOME,Screen.PROFILE,Screen.VIDEO,Screen.CATALOG))transition(navigate) else navigate()
        }},onChannel=onChannel,onVideo={select(it,Screen.VIDEO)},onMosaic={if(account.str("id").isBlank()){notice=NEXO_V8_LOGIN;controls=true}else if(video.size>1){mosaicReturn=selected;pendingWatch=null;ad=null;smartQueue=emptyList();
            if(selected==null||youtubeVideoId(selected?.url.orEmpty())!=null){liveRequested=false;player.pause();player.stop();player.clearMediaItems();selected=null;bindSync(null)}
            mosaic=true}},onInteraction={if(interaction){if(watch)exitInteraction19()else interaction=false}else{compactInteraction14=watch&&!controls;if(compactInteraction14)v27SuppressVideoWake=activity;interaction=true}},
        onNotice={notice=it},mosaicContent=if(mosaic && screen==Screen.VIDEO) ({
            NativeMosaic(video,data,foreground=foreground,sharedPlayer=player.takeIf{selected!=null&&player.mediaItemCount>0},sharedChannelId=selected?.id,pauseAdImage=pauseAdImage,pauseProgram=currentProgram,pausePresenter=currentPresenter,onExit={val ch=mosaicReturn?:video.firstOrNull();if(ch!=null)select(ch,Screen.VIDEO)else home()},onSelect={select(it,Screen.VIDEO)},weather=weather,avatar=displayAvatar,onProfile={openPage(Screen.PROFILE)},onHome={home()},onAudio={audio.firstOrNull()?.let{select(it,Screen.AUDIO)}},onInteraction={interaction=true},onSchedule={scheduleOpening=true},onCep={fromInteraction=false;showTemporaryPanel("cep");interaction=false},interactionOpen=interaction,modal=interaction||(panel!=null&&!panelPinned)||notice!=null)
        }) else null) }
    if (!startup && watch && !mosaic && ad == null && smartQueue.isEmpty() && panel == null && !interaction) {
        val product = remember(campaigns, stationDate, currentProgram.str("id"), track.str("titulo"), track.str("artista")) {
            nativeProductAd(campaigns, stationDate, currentProgram.str("id"), track.str("titulo"), track.str("artista"))
        }
        product?.let { NativeProductAd(it) }
    }
    val hasAdvertisedProduct:suspend (JSONObject)->Boolean={media->val owner=station?.ownerId;if(owner==null||account.str("id").isBlank())false else services.hasSavedProduct(owner,account.str("id"),media.str("link"))}
    val saveAdvertisedProduct:suspend (JSONObject)->Boolean={media->val owner=station?.ownerId;if(owner==null||account.str("id").isBlank())false else try{services.saveProduct(owner,media);true}catch(e:CancellationException){throw e}catch(_:Exception){false}}
    fun trackPlayback(media:JSONObject,event:String){
        val campaign=media.str("localCampaignId")
        val placement=media.str("placement")
        if(campaign.isNotBlank()&&placement.isNotBlank())scope.launch{
            services.reportHomeAd(campaign,event,placement)
        }
    }
    ad?.let{media->NativePreroll(media,selected?.type=="audio_live",onLocalMetric={trackPlayback(media,it)},onSaveProduct=saveAdvertisedProduct,productAvatar=displayAvatar,cartOwnerKey=account.str("id")+"|"+station?.ownerId.orEmpty(),onCheckProduct=hasAdvertisedProduct,onStarted={prerollFrequency.played(activeAdPlacement,System.currentTimeMillis())},onEnding={adFromHome=false;adEnding=true},onFinish={ad=null;adFromHome=false;adEnding=false;activeAdPlacement="";scope.launch { withFrameNanos { };resumeLive(resumeAfterAd) }})}
    val activeSmartMedia=if(ad==null)smartQueue.getOrNull(smartIndex)?.let{smartSerial to it}else null
    var retainedSmartMedia by remember{mutableStateOf<Pair<Int,JSONObject>?>(null)}
    SideEffect{if(activeSmartMedia!=null)retainedSmartMedia=activeSmartMedia}
    AnimatedVisibility(visible=activeSmartMedia!=null,enter=fadeIn(tween(500)),exit=fadeOut(tween(500))){
        (activeSmartMedia?:retainedSmartMedia)?.let{(serial,media)->val audienceUser=account.str("id");val audienceProfile=selectedProfileId;val audienceOwner=station?.ownerId.orEmpty();val audienceBreak=smartBreakEpoch;key(if(positivaSequentialBreak)serial else 0){NativePreroll(media,false,onLocalMetric={trackPlayback(media,it)},onStarted={},onFinish={if(!positivaSequentialBreak&&smartQueue.isNotEmpty()&&smartSerial==serial){smartFailures++;if(smartTimelineDurations.isEmpty()){if(smartFailures>=smartQueue.size)smartQueue=emptyList()else{smartIndex=(smartIndex+1)%smartQueue.size;smartSerial++}}}},smart=true,breakTiming={smartWindow?.timing(android.os.SystemClock.elapsedRealtime())},onPlayed={if(smartSerial==serial){if(!positivaSequentialBreak)smartFailures=0;positivaPlayedSerial=serial}},onBack={home()},commercialPhone=data?.optJSONObject("empresa").str("telefone_comercial"),smartSerial=serial,smartActive=activeSmartMedia!=null,onAnalytics={kind,view,watched,duration->smartAnalytics.record(audienceUser,audienceProfile,audienceOwner,media,audienceBreak,kind,view,watched,duration)},liveSeekPosition={if(serial!=smartSerial)null else if(positivaSequentialBreak)positivaInitialSeek else smartPosition()?.takeIf{it.index==smartIndex&&it.ordinal==smartSlot}?.offsetMs},onSmartResult=if(positivaSequentialBreak){{completed:Boolean->
            if(smartQueue.isNotEmpty()&&smartSerial==serial){
                val window=smartWindow;val now=android.os.SystemClock.elapsedRealtime()
                if(window!=null&&window.deadline>now){
                    smartFailures=if(completed)0 else smartFailures+1
                    android.util.Log.i("NexoSmartBreak","R02 clip end serial=$serial completed=$completed remaining=${window.timing(now).second}")
                    if(smartFailures>=smartQueue.size){finishSmartBreak("media_unavailable",false);smartWindow=window;smartDeadline=window.deadline}
                    else{smartIndex=(smartIndex+1)%smartQueue.size;smartSlot++;positivaInitialSeek=0L;positivaPlayedSerial=-1;smartSerial++}
                }
            }
        }}else null,onSaveProduct=saveAdvertisedProduct,productAvatar=displayAvatar,cartOwnerKey=account.str("id")+"|"+station?.ownerId.orEmpty(),onCheckProduct=hasAdvertisedProduct)}}
    }
    AnimatedVisibility(visible=startup, enter=fadeIn(tween(650)), exit=fadeOut(tween(650))) {
        StartupSplash(startupStage)
    }
    NativePauseAds(pauseAdVisible,pauseAdImage,currentProgram,currentPresenter,data){pauseAdsRequested=false;controls=true;resumeLive(true);if(selected?.type=="audio_live")audioIntent=true}
    val positivaVodName=displayProfileName
    val positivaVodBrand=remember{mutableStateOf(false)}
    LaunchedEffect(catalogEpisode==null){if(catalogEpisode==null)positivaVodBrand.value=false}
    var positivaAutoNext by remember{mutableStateOf(false)}
    catalogEpisode?.let{episode->
        fun closeCatalogEpisode(){positivaAutoNext=false;catalogEpisode=null;controls=true;if(catalogResumeLive)resumeLive(true);catalogResumeLive=false}
        val queue=episode.rows("v28Playlist").ifEmpty{listOf(episode)}
        val currentIndex=queue.indexOfFirst{it.str("videoId")==episode.str("videoId")}.coerceAtLeast(0)
        fun selectCatalogEpisode(index:Int){if(catalogEpisode!==episode)return;val target=queue.getOrNull(index)?:return;catalogEpisode=JSONObject(target.toString()).put("v28Playlist",org.json.JSONArray(queue)).put("v23Auto",episode.optBoolean("v23Auto"))}
        fun nextCatalogEpisode(){if(!episode.optBoolean("v23Auto"))return;if(currentIndex<queue.lastIndex){positivaAutoNext=NexoTvParity.enabled;selectCatalogEpisode(currentIndex+1)}else closeCatalogEpisode()}
        key(episode.str("videoId")){NexoV18VodPlayer(episode,station?.ownerId,account.str("id"),selectedProfileId,station?.logoUrl,stationName,displayAvatar,weather,data,currentProgram,currentPresenter,pauseAdImage,foreground,activity,onComplete={nextCatalogEpisode()},playlist=queue,playlistIndex=currentIndex,onSelectVideo={positivaAutoNext=false;selectCatalogEpisode(it)},spectrum=spectrum,listenerName15=displayProfileName,resolveAlternate={row,excluded->services.v30FindAlternateClip(row.str("artista").ifBlank{row.str("artist")},row.str("titulo").ifBlank{row.str("title")},excluded)},brandShown=positivaVodBrand,automaticNext=positivaAutoNext){closeCatalogEpisode()}}
        if(NexoTvParity.enabled&&(episode.str("catalog").contains("Top",true)||episode.optBoolean("v23Auto")))NexoPositivaVodBrand(station?.logoUrl,positivaVodBrand.value,positivaVodName)

    }
    if(diagnostic)NativePerformanceOverlay(player,musicMode,musicReads,verifiedWakes,totalRecoveries,lastMusicResponse,lastMusicRtt,syncStatus,forcePolling){forcePolling=!forcePolling;prefs.edit().putBoolean("music_force_polling",forcePolling).apply()}
    }
    }
}

private fun syncTrackStart(payload: JSONObject, legacyStart: Long): Long =
    if (payload.has("syncTrackStartTime")) nativeEpoch(payload.opt("syncTrackStartTime")) else legacyStart

internal fun nativeEpoch(value:Any?):Long {val n=(value as? Number)?.toDouble()?:value?.toString()?.toDoubleOrNull();return if(n!=null&&n.isFinite()&&n>0)(if(n<1e12)n*1000 else n).toLong()else runCatching{java.time.Instant.parse(value.toString()).toEpochMilli()}.getOrDefault(0L)}

internal fun deduplicateNativeHistory(rows:List<JSONObject>):List<JSONObject>{
    fun key(row:JSONObject)=historyNormalized(row.str("musica"))+"|"+historyNormalized(row.str("artista"))
    fun second(row:JSONObject):Int?{val p=row.str("horario").substringBefore(".").split(":");if(p.size<2)return null;return (p[0].toIntOrNull()?:return null)*3600+(p[1].toIntOrNull()?:return null)*60+(p.getOrNull(2)?.toIntOrNull()?:0)}
    val seen=mutableSetOf<String>();val out=mutableListOf<JSONObject>()
    for(row in rows){val k=key(row);if(k=="|")continue
        if(!seen.add(k+"|"+row.str("dia")+"|"+row.str("horario").take(8)))continue
        val prev=out.lastOrNull();val a=second(row);val b=prev?.let{second(it)}
        if(prev!=null&&key(prev)==k&&row.str("dia")==prev.str("dia")&&a!=null&&b!=null&&kotlin.math.abs(a-b)<=180)continue
        out.add(row)
    };return out
}

internal fun isNativeBreak(track:JSONObject?):Boolean=listOf(track.str("titulo"),track.str("artista")).any{it.trim().lowercase(Locale.ROOT) in setOf("break","intervalo","intervalo comercial","commercial break","ebs curtas")}

/** Both live channels show the dedicated video creative during a Smart Break. */
internal fun smartBreakVideoMedia(media:List<JSONObject>):List<JSONObject> = media.filter{it.str("placement")=="smart_break_video"&&it.str("url").startsWith("https://")}.sortedBy{it.optInt("order")}

internal const val HOME_BACKGROUND_AD_MS=10_000L
internal fun nativeInteractionPlacement(panel:String?):String=when(panel){"lyrics"->"lyrics_ads";"chat"->"chat_ads";"poll","battle"->"poll_ads";"weather"->"weather_ads";"history"->"history_ads";else->""}
internal fun nativeInteractionAds(campaigns:List<JSONObject>,date:String,program:String):Map<String,List<JSONObject>>{
    val placements=setOf("lyrics_ads","chat_ads","poll_ads","weather_ads","history_ads")
    return campaigns.filter{it.str("start_date")<=date&&it.str("end_date")>=date&&(it.strings("program_ids").isEmpty()||program in it.strings("program_ids"))}.sortedBy{it.str("id")}.flatMap{it.rows("media")}.filter{it.str("placement") in placements&&safeImage(it.str("url"))!=null}.groupBy{it.str("placement")}
}
internal fun homeBackgroundAdProgress(endsAt:Long,now:Long):Float=(1f-(endsAt-now).toFloat()/HOME_BACKGROUND_AD_MS).coerceIn(0f,1f)

// NEXO_PROFILE_SKELETON_V2

// NEXO_PERFIS_TRANSICAO_P1

// NEXO_HOME_P2_V1

// NEXO_SPLASH_HOME_V1

// NEXO_NAV_COMPACT_V4

// NEXO_V7_FOUR

// NEXO_V8_GUEST_CHANNELS

// NEXO_V9_STABILITY

// NEXO_LOCAL_V10_20261202

// NEXO_LOCAL_V11_20261202

// NEXO_LOCAL_V12_20261202

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V14_20261202

// NEXO_LOCAL_V15_20261202

// NEXO_LOCAL_V16_20261202

// NEXO_LOCAL_V17_20261202

// NEXO_LOCAL_V18_20261202

// V20: all schedule arithmetic uses the already downloaded duration (seconds) and monotonic clock.
internal data class NexoV20Slot(val index:Int,val ordinal:Long,val offsetMs:Long)
internal fun nexoV20Slot(durations:List<Long>,elapsed:Long):NexoV20Slot? {
    if(durations.isEmpty()||durations.any{it<=0L||it>3_600_000L})return null
    val total=durations.sum();val time=elapsed.coerceAtLeast(0L);var offset=time%total
    for(i in durations.indices){if(offset<durations[i])return NexoV20Slot(i,(time/total)*durations.size+i,offset);offset-=durations[i]}
    return null
}
internal fun nexoV20Durations(media:List<JSONObject>):List<Long> {
    val result=media.map{val d=it.optDouble("duration",0.0);if(d.isFinite()&&d>0.0&&d<=3600.0)(d*1000.0).toLong()else 0L}
    return if(result.all{it>0L})result else emptyList()
}
// Local measurement, no periodic network requests per creative. A random installation ID is not a person.
internal class NexoV20Exposure(private val event:(String,String,Long,Long)->Unit){
    private val id=java.util.UUID.randomUUID().toString();private var started=false;private var finished=false
    private var first=0L;private var watched=0L;private var duration=0L;private var pos=-1L;private var last=0L;private var correction=0L
    fun start(position:Long,d:Long){if(started)return;started=true;first=position.coerceAtLeast(0L);duration=d.coerceAtLeast(0L);pos=position;last=android.os.SystemClock.elapsedRealtime();event("impression",id,0L,duration)}
    fun sample(playing:Boolean,position:Long,d:Long){if(!started||finished)return;val now=android.os.SystemClock.elapsedRealtime();val dt=(now-last).coerceIn(0L,1500L);val delta=position-pos;if(playing&&delta in 1L..(dt+350L))watched+=minOf(dt,delta);last=now;pos=position;if(d>0L)duration=d}
    fun canCorrect():Boolean{val now=android.os.SystemClock.elapsedRealtime();if(now-correction<5000L)return false;correction=now;return true}
    fun click(){if(started&&!finished)event("product_click",id,0L,duration)}
    fun cart(){if(started&&!finished)event("cart_add",id,0L,duration)}
    fun finish(){if(!started||finished)return;finished=true;event("exposure",id,watched,duration);if(duration>0L&&first<=1000L&&watched>=duration*.95)event("complete",id,watched,duration)}
}
internal class NexoV20Analytics(context:android.content.Context){
    private val prefs=context.getSharedPreferences("nexo_smart_analytics_v20",0)
    private val device=prefs.getString("device",null)?:java.util.UUID.randomUUID().toString().also{prefs.edit().putString("device",it).apply()}
    private fun key(user:String)="queue:"+user.ifBlank{"guest"}
    private fun read(user:String)=runCatching{org.json.JSONArray(prefs.getString(key(user),"[]"))}.getOrElse{org.json.JSONArray()}
    fun record(user:String,profile:String,owner:String,media:JSONObject,epoch:Long,kind:String,view:String,watched:Long,duration:Long){
        val campaign=media.str("nexoCampaignId");val url=media.str("url");if(owner.isBlank()||campaign.isBlank()||url.isBlank()||epoch<=0L)return
        val a=read(user);val next=org.json.JSONArray();for(i in maxOf(0,a.length()-1999) until a.length())next.put(a.optJSONObject(i))
        next.put(JSONObject().put("event_id",java.util.UUID.randomUUID().toString()).put("device_id",device).put("profile",profile).put("owner",owner).put("campaign",campaign).put("creative",url).put("product_link",media.str("link")).put("break_start",epoch).put("kind",kind).put("view_id",view).put("watched_ms",watched.coerceIn(0L,3_600_000L)).put("duration_ms",duration.coerceIn(0L,3_600_000L)).put("occurred_at",java.time.Instant.now().toString()).put("platform","tv"))
        prefs.edit().putString(key(user),next.toString()).apply()
    }
    suspend fun flush(user:String,services:NativeServices):Boolean {
        val a=read(user);if(a.length()==0)return true
        val batch=org.json.JSONArray();val ids=mutableSetOf<String>();for(i in 0 until minOf(a.length(),100)){val e=a.optJSONObject(i)?:continue;batch.put(e);ids.add(e.str("event_id"))}
        if(ids.isEmpty())return true
        return try{val result=services.rpc("nexo_smart_analytics_batch",JSONObject().put("p_events",batch),user.isNotBlank()) as? JSONObject
            if(result?.optBoolean("ok")!=true)return false
            val acknowledged=result.optJSONArray("accepted")?:return false;val ack=(0 until acknowledged.length()).map{acknowledged.optString(it)}.toSet().intersect(ids);if(ack.isEmpty())return false
            val fresh=read(user);val left=org.json.JSONArray();for(i in 0 until fresh.length()){val e=fresh.optJSONObject(i)?:continue;if(e.str("event_id") !in ack)left.put(e)};prefs.edit().putString(key(user),left.toString()).apply();true
        }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){false}
    }
}

// NEXO_LOCAL_V20_20261202

// NEXO_LOCAL_V23_20261203

// NEXO_LOCAL_V24_20261203

// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V26_20261203

// NEXO_LOCAL_V27_20261203

// NEXO_LOCAL_V28_20261203

// NEXO_LOCAL_V30_20261203

// NEXO_LOCAL_V31_20261203

// Pure timing logic, separately exercised by the V32 regression tests.
internal data class V32BreakWindow(val start:Long,val duration:Double,val deadline:Long){
    fun timing(elapsed:Long):Pair<Float,Long>{
        val remaining=(deadline-elapsed).coerceAtLeast(0L)
        val total=duration*1000.0
        val progress=(1.0-remaining/total).coerceIn(0.0,1.0).toFloat()
        return progress to kotlin.math.ceil(remaining/1000.0).toLong()
    }
    companion object{
        fun create(start:Long,duration:Double,serverNow:Long,elapsed:Long):V32BreakWindow?{
            if(start<=0L||serverNow<start||!duration.isFinite()||duration<=0.0||duration>86400.0)return null
            val remaining=(kotlin.math.ceil(duration*1000.0).toLong()-(serverNow-start)).coerceAtLeast(0L)
            return V32BreakWindow(start,duration,elapsed+remaining)
        }
    }
}
// NEXO_LOCAL_V32_20261203
// NEXO_LOCAL_V35_20261204

// NEXO_POSITIVA_RODADA_07_20261209

// NEXO_POSITIVA_RODADA_08

// NEXO_POSITIVA_RODADA_09

// NEXO_POSITIVA_RODADA_10A

// NEXO_POSITIVA_RODADA_11

// NEXO_POSITIVA_RODADA_12

// NEXO_POSITIVA_RODADA_13

// NEXO_POSITIVA_RODADA_14

// NEXO_POSITIVA_RODADA_15

// NEXO_POSITIVA_SMART_BREAK_REVIEW_01

// NEXO_POSITIVA_SMART_BREAK_REVIEW_02
