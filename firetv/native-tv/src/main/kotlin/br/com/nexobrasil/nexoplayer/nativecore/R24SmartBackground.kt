package br.com.nexobrasil.nexoplayer.nativecore

import android.content.Context
import android.graphics.Bitmap
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.json.JSONObject
import java.net.URL
import java.net.URLEncoder
import java.net.HttpURLConnection

internal data class R24ResolvedPhoto(val source:NexoBackgroundImage,val bitmap:Bitmap)
internal object R24SmartBackground {
    suspend fun candidates(artist:String,approved:List<NexoBackgroundImage>,excluded:Set<String>):List<NexoBackgroundImage> {
        if(artist.isBlank())return emptyList()
        val pool=if(R20BackgroundPolicy.isDuo(artist)) listOf(NexoBackgroundImage(R20BackgroundPolicy.duoPhoto,"Mais Goiás / divulgação")) else approved
        return pool.filter { it.url.startsWith("https://") && it.url.substringBefore("?") !in excluded && R20BackgroundPolicy.allowed(artist,it.url) }.distinctBy{it.url.substringBefore("?")}
    }
    suspend fun alternatives(artist:String,excluded:Set<String>):List<NexoBackgroundImage> {
        if(R20BackgroundPolicy.isDuo(artist)||artist.isBlank())return emptyList()
        val commons=try{withTimeoutOrNull(16000L){R22LandscapePhotos.find(artist)}.orEmpty()}catch(e:CancellationException){throw e}catch(_:Exception){emptyList()}
        return candidates(artist,commons,excluded)
    }
    private data class ArtistCache(val until:Long,val photo:List<NexoBackgroundImage>)
    private val artistCache=android.util.LruCache<String,ArtistCache>(64)
    suspend fun deezer(artist:String,excluded:Set<String>):List<NexoBackgroundImage> = withContext(Dispatchers.IO){
        if(R20BackgroundPolicy.isDuo(artist)||artist.isBlank())return@withContext emptyList()
        val key=R24Rules.artistKey(artist)
        artistCache.get(key)?.takeIf{it.until>System.currentTimeMillis()}?.let{return@withContext it.photo.filter{p->p.url.substringBefore("?") !in excluded}}
        val names=listOf(artist,artist.replace(Regex("(?i) +e +")," & "),artist.replace("&"," e ")).distinct()
        val result=mutableListOf<NexoBackgroundImage>()
        for(name in names){
            try{
                val c=URL("https://api.deezer.com/search/artist?q="+URLEncoder.encode(name,"UTF-8")+"&limit=15").openConnection() as HttpURLConnection
                try{
                    c.connectTimeout=3000;c.readTimeout=3500;c.setRequestProperty("Accept","application/json");c.setRequestProperty("User-Agent","NexoPlayerTV/0.1.76")
                    val status=c.responseCode
                    if(status !in 200..299){Log.w("NexoBackground","deezer HTTP $status artist=$key");continue}
                    val root=JSONObject(c.inputStream.bufferedReader().use{it.readText()})
                    val artistRows=root.rows("data").filter{R24Rules.artistKey(it.str("name"))==key}
                    // Never choose the first fuzzy result or an album image.
                    for(row in artistRows.take(1)){
                        val url=row.str("picture_xl").ifBlank{row.str("picture_big")}
                        val host=runCatching{android.net.Uri.parse(url).host.orEmpty().lowercase()}.getOrDefault("")
                        if(url.startsWith("https://")&&(host=="dzcdn.net"||host.endsWith(".dzcdn.net")||host=="deezer.com"||host.endsWith(".deezer.com"))&&!url.contains("d41d8cd98f00b204e9800998ecf8427e")&&!url.contains("2a7c75fe7e249e43eb37b1e84b8ba8ba"))result.add(NexoBackgroundImage(url,"Deezer · foto do artista · recorte 16:9",true))
                    }
                    Log.i("NexoBackground","deezer artist=$key exact=${artistRows.size} photos=${result.size}")
                }finally{c.disconnect()}
            }catch(e:CancellationException){throw e}catch(e:Exception){Log.w("NexoBackground","deezer lookup failed artist=$key",e)}
            if(result.isNotEmpty())break
        }
        val unique=result.distinctBy{it.url}
        artistCache.put(key,ArtistCache(System.currentTimeMillis()+if(unique.isEmpty())60_000L else 3_600_000L,unique))
        candidates(artist,unique,excluded)
    }
    suspend fun decode(context:Context,artist:String,photo:NexoBackgroundImage,top:Boolean):R24ResolvedPhoto? {
        if(!R20BackgroundPolicy.allowed(artist,photo.url))return null
        val url=photo.url
        val host=runCatching{android.net.Uri.parse(url).host.orEmpty().lowercase()}.getOrDefault("")
        if(photo.credit.isBlank()&&!R20BackgroundPolicy.isOverride(url)&&!listOf("dzcdn.net","deezer.com","fanart.tv","wikimedia.org").any{host==it||host.endsWith("."+it)})return null
        if(listOf("placeholder","no-image","no_image","meme","parody","parodia","midjourney").any{url.contains(it,true)})return null
        val bitmap=try{withTimeoutOrNull(7000L){cropSlots.withPermit{R19SmartBackground.load(context,url,top,photo.verifiedArtistPortrait)}}}catch(e:CancellationException){throw e}catch(_:Exception){null}
        if(bitmap==null){Log.w("NexoBackground","R25 rejected/failed landscape artist="+R24Rules.artistKey(artist)+" host="+host);return null}
        Log.i("NexoBackground","R25 landscape ready artist="+R24Rules.artistKey(artist)+" host="+host+" size="+bitmap.width+"x"+bitmap.height)
        return R24ResolvedPhoto(photo,bitmap)
    }
    private val lookupScope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    private val lookupSlots=Semaphore(4)
    private val pending=mutableMapOf<String,Deferred<List<NexoBackgroundImage>>>()
    private val cropSlots=Semaphore(2)
    private fun source(artist:String,commons:Boolean):Deferred<List<NexoBackgroundImage>> = synchronized(pending){
        val key=R24Rules.artistKey(artist)+":"+commons
        pending[key]?.let{return@synchronized it}
        if(pending.size>=16)return@synchronized CompletableDeferred(emptyList<NexoBackgroundImage>())
        val job=lookupScope.async(start=kotlinx.coroutines.CoroutineStart.LAZY){lookupSlots.withPermit{
            if(commons)alternatives(artist,emptySet()) else deezer(artist,emptySet())
        }}
        pending[key]=job
        job.invokeOnCompletion{synchronized(pending){if(pending[key]===job)pending.remove(key)}}
        job.start();job
    }
    private suspend fun filtered(artist:String,rows:List<NexoBackgroundImage>,excluded:Set<String>)=candidates(artist,rows,excluded)
    suspend fun discover(artist:String,excluded:Set<String>):List<NexoBackgroundImage> {
        val commons=source(artist,true);val portraits=source(artist,false)
        // Prefer native landscape when available promptly, but do not hold a ready artist photo
        // behind a slow source. Independent searches can populate the existing source caches.
        val early=withTimeoutOrNull(1400L){commons.await()}.orEmpty()
        val wide=filtered(artist,early.filter{!it.verifiedArtistPortrait},excluded)
        if(wide.isNotEmpty())return wide+filtered(artist,early.filter{it.verifiedArtistPortrait},excluded)
        val fallback=withTimeoutOrNull(8000L){portraits.await()}.orEmpty()
        val a=if(commons.isCompleted)commons.await() else early
        val ready=filtered(artist,a.filter{!it.verifiedArtistPortrait}+fallback+a.filter{it.verifiedArtistPortrait},excluded)
        if(ready.isNotEmpty())return ready
        return filtered(artist,withTimeoutOrNull(16000L){commons.await()}.orEmpty(),excluded)
    }
    suspend fun discoverAll(artist:String,excluded:Set<String>):List<NexoBackgroundImage> {
        val commons=source(artist,true);val portraits=source(artist,false)
        val a=withTimeoutOrNull(16000L){commons.await()}.orEmpty()
        val d=withTimeoutOrNull(8000L){portraits.await()}.orEmpty()
        return filtered(artist,a.filter{!it.verifiedArtistPortrait}+d+a.filter{it.verifiedArtistPortrait},excluded)
    }
    suspend fun first(context:Context,artist:String,approved:List<NexoBackgroundImage>,top:Boolean,excluded:Set<String> = emptySet()):R24ResolvedPhoto? {
        Log.i("NexoBackground","resolve artist="+R24Rules.artistKey(artist)+" approved="+approved.size+" top="+top)
        val seen=mutableSetOf<String>()
        suspend fun tryPool(pool:List<NexoBackgroundImage>):R24ResolvedPhoto? {
            for(photo in pool){if(!seen.add(photo.candidateKey()))continue;decode(context,artist,photo,top)?.let{return it}}
            return null
        }
        tryPool(candidates(artist,approved,excluded))?.let{return it}
        tryPool(discover(artist,excluded))?.let{return it}
        tryPool(discoverAll(artist,excluded))?.let{return it}
        Log.d("NexoBackground","R24 no usable landscape for "+R24Rules.artistKey(artist));return null
    }
}
