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
    private var isVod = false
    private var reportTimeline:(Double,Double,Boolean)->Unit = {_,_,_->}
    private var reportPlaying: (Boolean) -> Unit = {}
    private var reportError: (String?) -> Unit = {}

    fun start(videoId: String, onPlaying: (Boolean) -> Unit, onError: (String?) -> Unit,vod:Boolean=false,startAt:Double=0.0,onTimeline:(Double,Double,Boolean)->Unit={_,_,_->}) {
        isVod=vod;reportTimeline=onTimeline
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
                        else { (v.parent as? android.view.ViewGroup)?.removeView(v) }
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
              <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#player,iframe{margin:0;width:100%;height:100%;background:#000;overflow:hidden;display:block}</style></head>
              <body><div id="player"></div><script>
              var player=null,ready=false,status=-1,fault=0,wants=false,silent=true,retryAt=0,vod=$vod,bufferingSince=0;
              function applyIntent(){if(!ready||fault!==0)return;if(silent)player.mute();else player.unMute();if(wants&&status!==1&&status!==3&&(!vod||status!==0))player.playVideo();else if(!wants&&(status===1||status===3))player.pauseVideo();}
              function setIntent(p,m){var changed=wants!==p||silent!==m;wants=p;silent=m;if(changed)applyIntent();else if(ready&&wants&&!vod&&status===3&&bufferingSince>0&&Date.now()-bufferingSince>20000&&Date.now()-retryAt>30000&&fault===0){retryAt=Date.now();player.playVideo();}else if(ready&&wants&&((!vod&&status===0)||status===2||status===5||status===-1)&&fault===0&&Date.now()-retryAt>5000){retryAt=Date.now();applyIntent();}}
              function onYouTubeIframeAPIReady(){player=new YT.Player('player',{videoId:'$videoId',width:'100%',height:'100%',playerVars:{autoplay:0,controls:0,start:$initialSeconds,playsinline:1,origin:'$origin',rel:0},events:{onReady:function(){ready=true;applyIntent();},onStateChange:function(e){status=e.data;bufferingSince=status===3?Date.now():0;},onError:function(e){fault=e.data;},onAutoplayBlocked:function(){fault=1000;}}});}
              function seekVod(sec){if(ready&&vod&&fault===0){player.seekTo(sec,true);return true;}return false;}
              function snapshot(){return JSON.stringify({status:status,fault:fault,ready:ready,position:ready&&vod?player.getCurrentTime():0,duration:ready&&vod?player.getDuration():0});}
              </script><script src="https://www.youtube.com/iframe_api"></script></body></html>
            """.trimIndent()
            w.loadDataWithBaseURL(origin + "/", html, "text/html", "UTF-8", null)
        } catch (e: Exception) {
            android.util.Log.e("NexoYoutube", "Cannot create WebView", e)
            fail("YouTube: player incompatível com este dispositivo.")
        }
    }

    fun isAlive(): Boolean = !released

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
            val cmd=if(isVod&&ready&&seek!=null&&seek.first!=lastSeekSerial&&seek.second.isFinite()){lastSeekSerial=seek.first;"seekVod("+seek.second.coerceAtLeast(0.0)+");"}else ""
            w.evaluateJavascript("if(typeof setIntent==='function'){"+cmd+"setIntent(" + requested + "," + muted + ");snapshot()}else null") { raw ->
                if (released || view !== w) return@evaluateJavascript
                inFlight = false
                val obj = runCatching { org.json.JSONObject(org.json.JSONTokener(raw).nextValue() as String) }.getOrNull() ?: return@evaluateJavascript
                ready = obj.optBoolean("ready")
                val fault = obj.optInt("fault")
                val playing = fault == 0 && obj.optInt("status") == 1
                if(isVod&&ready&&fault==0)reportTimeline(obj.optDouble("position",0.0),obj.optDouble("duration",0.0),obj.optInt("status")==0)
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
        reportPlaying = {}; reportError = {};reportTimeline={_,_,_->}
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

@Composable internal fun NativeYoutubeEmbed(videoId:String,modifier:Modifier,requested:Boolean,muted:Boolean,onPlaying:(Boolean)->Unit,onError:(String?)->Unit,vod:Boolean=false,startAt:Double=0.0,seek:Pair<Int,Double>?=null,onTimeline:(Double,Double,Boolean)->Unit={_,_,_->}){
    var host by remember(videoId){mutableStateOf<NexoYoutubeHost?>(null)}
    val latestPlaying by rememberUpdatedState(onPlaying)
    val latestError by rememberUpdatedState(onError)
    val play by rememberUpdatedState(requested)
    val mute by rememberUpdatedState(muted)
    val latestTimeline by rememberUpdatedState(onTimeline)
    val latestSeek by rememberUpdatedState(seek)
    key(videoId){
        AndroidView(factory={context ->
            NexoYoutubeHost(context).also { h ->
                host=h
                h.start(videoId,{ if(host===h)latestPlaying(it) },{ if(host===h)latestError(it) },vod,startAt,{p,d,e->if(host===h)latestTimeline(p,d,e)})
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
        while(host===h&&h.isAlive()){h.poll(play,mute,latestSeek);delay(if(vod&&play)500L else if(play)1200L else 2000L)}
    }
}

// NEXO_LOCAL_V17_20261202

// NEXO_LOCAL_V18_20261202

// NEXO_LOCAL_V21_20261202
