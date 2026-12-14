package br.com.nexobrasil.nexoplayer.nativecore

import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay
import java.net.URI

// Official YouTube IFrame player only. No Nexo screens or navigation use this adapter.
internal fun youtubeVideoId(raw:String):String? = runCatching {
    val uri=URI(raw.trim())
    if(uri.scheme !in listOf("http","https"))return null
    val host=uri.host?.lowercase()?.removePrefix("www.")?:return null
    val segments=uri.path.orEmpty().split('/').filter{it.isNotBlank()}
    val candidate=when(host){
        "youtu.be"->segments.firstOrNull()
        "youtube.com","m.youtube.com","youtube-nocookie.com"->if(segments.firstOrNull() in listOf("embed","live","shorts"))segments.getOrNull(1) else if(uri.path=="/watch")uri.rawQuery.orEmpty().split('&').firstOrNull{it.startsWith("v=")}?.substringAfter("v=")else null
        else->null
    }
    candidate?.takeIf{it.matches(Regex("[A-Za-z0-9_-]{11}"))}
}.getOrNull()

internal fun nativeVideoChannels(channels:List<StationChannel>,slug:String):List<StationChannel>{
    val videos=channels.filter{it.type=="video_live"}
    return videos
}

// NEXO_YOUTUBE_V17_3: each embedded session owns one WebView and its callbacks.
private class NexoYoutubeHost(context: android.content.Context) : android.widget.FrameLayout(context) {
    private var view: WebView? = null
    private var released = false
    private var inFlight = false
    private var pendingSince = 0L
    private var startedAt = 0L
    private var ready = false
    private var lastPlaying: Boolean? = null
    private var lastFault = 0
    private var lastSeekSerial = -1
    private var lastBufferLog = 0L
    private var lastQualityLog = 0L
    private var lastR26Quality = ""
    private var isVod = false
    private val vodCompletion=V32VodCompletion()
    private var reportTimeline:(Double,Double,Boolean)->Unit = {_,_,_->}
    private var reportBuffered:(Double)->Unit = {}
    private var reportPlaying: (Boolean) -> Unit = {}
    private var reportError: (String?) -> Unit = {}

    fun start(videoId: String, onPlaying: (Boolean) -> Unit, onError: (String?) -> Unit,vod:Boolean=false,startAt:Double=0.0,onTimeline:(Double,Double,Boolean)->Unit={_,_,_->},onBufferedAhead:(Double)->Unit={}) {
        isVod=vod;reportTimeline=onTimeline;reportBuffered=onBufferedAhead
        val initialSeconds=startAt.takeIf{it.isFinite()}?.coerceAtLeast(0.0)?.toInt()?:0
        reportPlaying = onPlaying
        reportError = onError
        if (!videoId.matches(Regex("[A-Za-z0-9_-]{11}"))) {
            fail("YouTube: endereço de vídeo inválido."); return
        }
        try {
            val origin = "https://" + context.packageName
            val w = WebView(context)
            view = w
            startedAt = android.os.SystemClock.elapsedRealtime()
            setBackgroundColor(android.graphics.Color.BLACK)
            isFocusable = false; isFocusableInTouchMode = false
            descendantFocusability = android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS
            w.apply {
                setBackgroundColor(android.graphics.Color.BLACK)
                setLayerType(android.view.View.LAYER_TYPE_NONE, null)
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                if(vod){settings.useWideViewPort = true;settings.loadWithOverviewMode = false;settings.textZoom = 100}
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                settings.mediaPlaybackRequiresUserGesture = false
                isFocusable = false; isFocusableInTouchMode = false
                webChromeClient = WebChromeClient()
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean =
                        request.isForMainFrame && request.url.host != context.packageName

                    override fun onRenderProcessGone(v: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                        android.util.Log.e("NexoYoutube", "Renderer terminated; crashed=" + detail.didCrash())
                        // Android requires detaching and destroying this exact failed WebView.
                        if (view === v) fail("YouTube: player indisponível. Volte ao canal para tentar novamente.", rendererGone = true)
                        else { (v.parent as? android.view.ViewGroup)?.removeView(v);runCatching{v.destroy()} }
                        return true
                    }

                    override fun onReceivedError(v: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                        if (request.isForMainFrame && view === v && !released) {
                            android.util.Log.w("NexoYoutube", "Page error=" + error.errorCode)
                            // Defer normal destruction until this WebView callback has returned.
                            post { if (view === v && !released) fail("YouTube: não foi possível carregar o canal.") }
                        }
                    }
                }
            }
            addView(w, android.widget.FrameLayout.LayoutParams(-1, -1))
            val html = """
              <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="preconnect" href="https://www.youtube.com"><link rel="preconnect" href="https://i.ytimg.com"><style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}#player,iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:#000}</style></head>
              <body><div id="player"></div><script>
              var player=null,ready=false,status=-1,fault=0,wants=false,silent=true,retryAt=0,vod=$vod,bufferingSince=0,fadeToken=0,lastSilent=null,r23Quality="unknown",r27BufferCount=0,r27BufferMs=0,r27FirstPlaying=0,r27Born=Date.now();
              function audioIntent(){if(lastSilent===silent)return;lastSilent=silent;var token=++fadeToken;if(silent){player.mute();return;}if(vod){player.setVolume(100);player.unMute();return;}player.setVolume(0);player.unMute();var start=Date.now();function step(){if(token!==fadeToken||silent||!ready)return;var v=Math.min(100,Math.round((Date.now()-start)/5));player.setVolume(v);if(v<100)setTimeout(step,50);}step();}
              function applyIntent(){if(!ready||fault!==0)return;audioIntent();if(wants&&status!==1&&status!==3&&(!vod||status!==0))player.playVideo();else if(!wants)player.pauseVideo();}
              function setIntent(p,m){var changed=wants!==p||silent!==m;wants=p;silent=m;if(changed)applyIntent();else if(ready&&wants&&!vod&&status===3&&bufferingSince>0&&Date.now()-bufferingSince>18000&&Date.now()-retryAt>35000&&fault===0){retryAt=Date.now();player.pauseVideo();setTimeout(function(){if(wants&&ready&&fault===0)player.playVideo();},350);}else if(ready&&wants&&((!vod&&status===0)||status===2||status===5||status===-1)&&fault===0&&Date.now()-retryAt>5000){retryAt=Date.now();applyIntent();}}
              var captionTimer=0,captionBusy=false,captionLast=0,captionWindow=0,captionAttempts=0,captionPlayingOnce=false;
              function nexoDisableCaptions(){
                if(!ready||!player||captionBusy)return;
                var now=Date.now();if(now-captionWindow>15000){captionWindow=now;captionAttempts=0;}
                if(captionAttempts>=6||now-captionLast<250)return;captionAttempts++;captionBusy=true;
                try{var options=typeof player.getOptions==='function'?(player.getOptions()||[]):[];
                  if(options.indexOf('captions')>=0){
                    if(typeof player.setOption==='function')try{var track=typeof player.getOption==='function'?player.getOption('captions','track'):null;if(!track||Object.keys(track).length>0)player.setOption('captions','track',{});}catch(e){}
                    if(typeof player.unloadModule==='function')try{player.unloadModule('captions');}catch(e){}
                  }
                }catch(e){}finally{captionLast=Date.now();captionBusy=false;}
              }
              function scheduleCaptionOff(){clearTimeout(captionTimer);captionTimer=setTimeout(function(){if(Date.now()-captionLast>250)nexoDisableCaptions();},350);}
              function captionStartup(){if(vod){scheduleCaptionOff();return;}nexoDisableCaptions();scheduleCaptionOff();setTimeout(nexoDisableCaptions,1200);setTimeout(nexoDisableCaptions,3000);}
              function onYouTubeIframeAPIReady(){player=new YT.Player('player',{videoId:'$videoId',width:vod&&document.documentElement.clientWidth>=200?document.documentElement.clientWidth:'100%',height:vod&&document.documentElement.clientHeight>=200?document.documentElement.clientHeight:'100%',playerVars:{autoplay:0,controls:0,start:$initialSeconds,playsinline:1,cc_load_policy:0,origin:'$origin',rel:0},events:{onReady:function(){ready=true;/* R26: CSS keeps the iframe at its actual full viewport. No repeated setSize calls. */captionStartup();applyIntent();},onPlaybackQualityChange:function(e){r23Quality=e.data||"unknown";},onApiChange:scheduleCaptionOff,onStateChange:function(e){var previous=status,now=Date.now();status=e.data;if(previous===3&&status!==3&&bufferingSince>0){r27BufferMs+=now-bufferingSince;bufferingSince=0;}if(status===3&&previous!==3){r27BufferCount++;bufferingSince=now;}if(status===1&&!r27FirstPlaying)r27FirstPlaying=now-r27Born;if(status===1&&(!${NexoTvParity.enabled}||!captionPlayingOnce)){captionPlayingOnce=true;captionStartup();}},onError:function(e){fault=e.data;},onAutoplayBlocked:function(){fault=1000;}}});}
              function seekVod(sec){if(ready&&vod&&fault===0){player.seekTo(sec,true);return true;}return false;}
              function snapshot(){return JSON.stringify({status:status,fault:fault,ready:ready,position:ready&&vod?player.getCurrentTime():0,duration:ready&&vod?player.getDuration():0,loaded:ready&&vod?player.getVideoLoadedFraction():0,quality:r23Quality,cssWidth:document.documentElement.clientWidth,cssHeight:document.documentElement.clientHeight,dpr:window.devicePixelRatio||1,iframeWidth:player&&player.getIframe?player.getIframe().clientWidth:0,iframeHeight:player&&player.getIframe?player.getIframe().clientHeight:0,bufferCount:r27BufferCount,bufferMs:r27BufferMs+(status===3&&bufferingSince>0?Date.now()-bufferingSince:0),firstPlayingMs:r27FirstPlaying});}
              </script><script src="https://www.youtube.com/iframe_api"></script></body></html>
            """.trimIndent()
            if(NexoTvParity.enabled&&vod)android.util.Log.i("NexoVodPerf","WebView hardwareAccelerated="+w.isHardwareAccelerated)
            w.loadDataWithBaseURL(origin + "/", html, "text/html", "UTF-8", null)
        } catch (e: Exception) {
            android.util.Log.e("NexoYoutube", "Cannot create WebView", e)
            fail("YouTube: player incompatível com este dispositivo.")
        }
    }

    fun isAlive(): Boolean = !released
    private var startedPlayback=false
    fun hasStartedPlayback():Boolean=startedPlayback

    fun poll(requested: Boolean, muted: Boolean,seek:Pair<Int,Double>?=null) {
        val w = view ?: return
        if (released) return
        val now = android.os.SystemClock.elapsedRealtime()
        if ((!ready && now - startedAt > 25000L) || (inFlight && now - pendingSince > 12000L)) {
            fail("YouTube: conexão com o player indisponível."); return
        }
        if (inFlight) return
        inFlight = true; pendingSince = now
        try {
            val cmd=if(isVod&&ready&&seek!=null&&seek.first!=lastSeekSerial&&seek.second.isFinite()){lastSeekSerial=seek.first;vodCompletion.onSeek();"seekVod("+seek.second.coerceAtLeast(0.0)+");"}else ""
            w.evaluateJavascript("if(typeof setIntent==='function'){"+cmd+"setIntent(" + requested + "," + muted + ");snapshot()}else null") { raw ->
                if (released || view !== w) return@evaluateJavascript
                inFlight = false
                val obj = runCatching { org.json.JSONObject(org.json.JSONTokener(raw).nextValue() as String) }.getOrNull() ?: return@evaluateJavascript
                ready = obj.optBoolean("ready")
                if(NexoTvParity.enabled&&isVod&&ready&&(obj.optString("quality","unknown")!=lastR26Quality||now-lastQualityLog>15000L)){lastQualityLog=now;lastR26Quality=obj.optString("quality","unknown");android.util.Log.i("NexoQuality","quality="+obj.optString("quality","unknown")+" buffered="+obj.optDouble("loaded",0.0)+" viewport="+w.width+"x"+w.height+" css="+obj.optInt("cssWidth")+"x"+obj.optInt("cssHeight")+" dpr="+obj.optDouble("dpr",1.0)+" iframe="+obj.optInt("iframeWidth")+"x"+obj.optInt("iframeHeight")+" position="+obj.optDouble("position",0.0)+" bufferCount="+obj.optInt("bufferCount")+" bufferMs="+obj.optLong("bufferMs")+" firstPlayingMs="+obj.optLong("firstPlayingMs"))}
                val fault = obj.optInt("fault")
                val playing = fault == 0 && obj.optInt("status") == 1
                if(playing&&!startedPlayback){startedPlayback=true;if(isVod)android.util.Log.i("NexoVodPerf","startupMs="+(now-startedAt))}
                if(isVod&&obj.optInt("status")==3&&now-lastBufferLog>5000L){lastBufferLog=now;android.util.Log.d("NexoYoutube","V27 buffering: loaded="+obj.optDouble("loaded",0.0)+" position="+obj.optDouble("position",0.0))}
                if(isVod&&ready&&fault==0){
                    val position=obj.optDouble("position",0.0);val duration=obj.optDouble("duration",0.0);val fraction=obj.optDouble("loaded",0.0)
                    reportBuffered((duration*fraction-position).takeIf{it.isFinite()}?.coerceAtLeast(0.0)?:0.0)
                    when(vodCompletion.sample(obj.optInt("status"),position,duration,requested,now)){
                        V32VodCompletion.Result.TERMINAL->{reportTimeline(position,duration,true)}
                        V32VodCompletion.Result.PREMATURE->{
                            android.util.Log.w("NexoYoutube","V32 premature end; position=$position duration=$duration")
                            post{if(!released&&view===w)fail("YouTube: vídeo terminou antes de confirmar a reprodução.")};return@evaluateJavascript
                        }
                        V32VodCompletion.Result.PROGRESS->{reportTimeline(position,duration,false)}
                        V32VodCompletion.Result.IGNORE->Unit
                    }
                }
                if (lastPlaying != playing) { lastPlaying = playing; reportPlaying(playing) }
                if (fault != lastFault) {
                    lastFault = fault
                    if (fault != 0) {
                        val message = when (fault) {
                            101, 150 -> "YouTube: transmissão não permite reprodução incorporada."
                            153 -> "YouTube: identificação do player não aceita."
                            1000 -> "YouTube: reprodução automática bloqueada."
                            else -> "YouTube: reprodução indisponível ($fault)."
                        }
                        // Do not recreate in a loop or restart another channel.
                        post { if (!released && view === w) fail(message) }
                    } else reportError(null)
                }
            }
        } catch (e: Exception) {
            android.util.Log.w("NexoYoutube", "JavaScript dispatch failed", e)
            fail("YouTube: player indisponível.")
        }
    }

    private fun fail(message: String, rendererGone: Boolean = false) {
        if (released) return
        val playing = reportPlaying; val error = reportError
        release(rendererGone)
        playing(false); error(message)
    }

    fun release(rendererGone: Boolean = false) {
        if (released) return
        released = true
        val w = view
        view = null; inFlight = false
        reportPlaying = {}; reportError = {};reportTimeline={_,_,_->};reportBuffered={}
        if (w != null) {
            if (!rendererGone) {
                runCatching { w.onPause() }
                runCatching { w.stopLoading() }
            }
            runCatching { (w.parent as? android.view.ViewGroup)?.removeView(w) }
            runCatching { w.destroy() }
        }
    }
}

@Composable internal fun NativeYoutubeEmbed(videoId:String,modifier:Modifier,requested:Boolean,muted:Boolean,onPlaying:(Boolean)->Unit,onError:(String?)->Unit,vod:Boolean=false,startAt:Double=0.0,seek:Pair<Int,Double>?=null,onTimeline:(Double,Double,Boolean)->Unit={_,_,_->},onBufferedAhead:(Double)->Unit={}){
    var host by remember(videoId){mutableStateOf<NexoYoutubeHost?>(null)}
    val latestPlaying by rememberUpdatedState(onPlaying)
    val latestError by rememberUpdatedState(onError)
    val play by rememberUpdatedState(requested)
    val mute by rememberUpdatedState(muted)
    val latestTimeline by rememberUpdatedState(onTimeline)
    val latestBuffered by rememberUpdatedState(onBufferedAhead)
    val latestSeek by rememberUpdatedState(seek)
    key(videoId){
        AndroidView(factory={context ->
            NexoYoutubeHost(context).also { h ->
                host=h
                h.start(videoId,{ if(host===h)latestPlaying(it) },{ if(host===h)latestError(it) },vod,startAt,{p,d,e->if(host===h)latestTimeline(p,d,e)},{ahead->if(host===h)latestBuffered(ahead)})
            }
        },modifier=modifier,onRelease={h ->
            // Invalidate callbacks before releasing the renderer on channel changes.
            if(host===h)host=null
            h.release()
        })
    }
    LaunchedEffect(host,requested,muted,seek){ host?.poll(requested,muted,seek) }
    LaunchedEffect(host){
        val h=host?:return@LaunchedEffect
        while(host===h&&h.isAlive()){h.poll(play,mute,latestSeek);delay(if(vod&&play&&!h.hasStartedPlayback())800L else if(vod&&play)1000L else if(play)1200L else 2000L)}
    }
}

// NEXO_LOCAL_V17_20261202

// NEXO_LOCAL_V18_20261202

// NEXO_LOCAL_V21_20261202

// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V27_20261203

// NEXO_LOCAL_V28_20261203

// NEXO_LOCAL_V29_20261203

// NEXO_LOCAL_V30_20261203

// NEXO_LOCAL_V31_20261203

// One instance per WebView, never reused for the next video. Only real progress
// during PLAYING can establish that an ENDED callback belongs to a played clip.
internal class V32VodCompletion{
    enum class Result{IGNORE,PROGRESS,TERMINAL,PREMATURE}
    private var lastPlaying:Double?=null
    private var advanced=0.0
    private var confirmed=false
    private var endedAt:Long?=null
    private var emitted=false
    fun onSeek(){lastPlaying=null;endedAt=null;emitted=false}
    fun sample(status:Int,position:Double,duration:Double,requested:Boolean,now:Long):Result{
        val valid=position.isFinite()&&position>=0.0&&duration.isFinite()&&duration>0.0
        if(status==1&&valid){
            endedAt=null;emitted=false
            val previous=lastPlaying
            if(previous!=null){val delta=position-previous;if(delta in 0.05..5.0)advanced+=delta}
            lastPlaying=position
            if(advanced>=0.5)confirmed=true
            return if(confirmed&&position<=duration+1.0)Result.PROGRESS else Result.IGNORE
        }
        if(status==0){
            if(emitted||!requested)return Result.IGNORE
            val nearEnd=valid&&position>=duration-2.0&&position<=duration+2.0
            if(confirmed&&nearEnd){emitted=true;return Result.TERMINAL}
            // A transient terminal state may arrive while the iframe initializes.
            val first=endedAt?:now.also{endedAt=it}
            if(now-first>=1500L){emitted=true;return Result.PREMATURE}
            return Result.IGNORE
        }
        endedAt=null
        return if(valid&&confirmed&&status==2&&position<=duration+1.0)Result.PROGRESS else Result.IGNORE
    }
}
// NEXO_LOCAL_V32_20261203

// NEXO_POSITIVA_RODADA_07_20261209

// NEXO_POSITIVA_RODADA_08

// NEXO_POSITIVA_RODADA_15
