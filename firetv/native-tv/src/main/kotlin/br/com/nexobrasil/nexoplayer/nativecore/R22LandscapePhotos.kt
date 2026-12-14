package br.com.nexobrasil.nexoplayer.nativecore

import android.text.Html
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.ensureActive
import kotlin.coroutines.coroutineContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Independent Commons lookup, including exact artist categories, with explicit rejection telemetry. */
internal object R22LandscapePhotos {
    private fun enc(s:String)=URLEncoder.encode(s,"UTF-8")
    internal fun nameMatches(name:String,file:String)=R24Rules.nameMatches(name,file)
    private data class Cached(val until:Long,val photos:List<NexoBackgroundImage>)
    private val cache=android.util.LruCache<String,Cached>(40)
    private fun clean(s:String)=Html.fromHtml(s,Html.FROM_HTML_MODE_LEGACY).toString().replace(Regex("\\s+")," ").trim()
    private const val api="https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2"
    private const val info="&prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=1280&iiextmetadatafilter=LicenseShortName%7CAttributionRequired%7CArtist%7CImageDescription%7CObjectName"
    private fun fetch(query:String,key:String):JSONObject? {
        val c=URL(api+query).openConnection() as HttpURLConnection
        try{
            c.connectTimeout=2500;c.readTimeout=3000
            c.setRequestProperty("User-Agent","NexoPlayerTV/0.1.76 (artist image; nexobrasil.net)")
            c.setRequestProperty("Accept","application/json")
            val status=c.responseCode
            if(status !in 200..299){Log.w("NexoBackground","commons HTTP $status artist=$key");return null}
            return JSONObject(c.inputStream.bufferedReader().use{it.readText()})
        }finally{c.disconnect()}
    }
    suspend fun find(artist:String):List<NexoBackgroundImage> = withContext(Dispatchers.IO){
        if(artist.isBlank()||artist.length>120||R20BackgroundPolicy.isDuo(artist))return@withContext emptyList()
        val key=R24Rules.artistKey(artist)
        cache.get(key)?.takeIf{it.until>System.currentTimeMillis()}?.let{return@withContext it.photos}
        val photos=mutableListOf<Pair<Double,NexoBackgroundImage>>()
        val names=listOf(artist,artist.replace(Regex("(?i) +e +")," & "),artist.replace("&"," e ")).map{it.replace("\"","").trim()}.distinct()
        val variants=(names+key).distinct().take(3)
        fun collect(root:JSONObject?,category:Boolean=false){
            val pages=root?.optJSONObject("query").rows("pages")
            var rejectedSize=0;var rejectedIdentity=0;var rejectedLicense=0
            for(page in pages){
                val item=page.optJSONArray("imageinfo")?.optJSONObject(0)?:continue
                val meta=item.optJSONObject("extmetadata")
                val license=meta?.optJSONObject("LicenseShortName").str("value")
                val author=clean(meta?.optJSONObject("Artist").str("value"))
                val attribution=meta?.optJSONObject("AttributionRequired").str("value").equals("true",true)
                val url=item.str("thumburl").ifBlank{item.str("url")}
                val subject=page.str("title")+" "+clean(meta?.optJSONObject("ImageDescription").str("value"))+" "+clean(meta?.optJSONObject("ObjectName").str("value"))
                val title=R24Rules.artistKey(page.str("title"))
                if((!category&&!nameMatches(artist,subject))||Regex("\\b(album cover|single cover|capa|poster|logo|meme|poster do single)\\b").containsMatchIn(title)){rejectedIdentity++;continue}
                if(!R23Rules.commonsLicense(license,attribution,author)){rejectedLicense++;continue}
                val w=item.optInt("width");val h=item.optInt("height")
                if(item.str("mime") !in setOf("image/jpeg","image/png","image/webp")||!R20BackgroundPolicy.wide(w,h)&&!R26Rules.canTryArtistCrop(w,h)||!url.startsWith("https://upload.wikimedia.org/")||!R20BackgroundPolicy.allowed(artist,url)){rejectedSize++;continue}
                val credit=listOf(author.take(100),license,"Wikimedia Commons · recorte",page.str("title").removePrefix("File:").take(90)).filter{it.isNotBlank()}.joinToString(" · ")
                photos.add((if(R20BackgroundPolicy.wide(w,h))R24Rules.aspectScore(w,h) else 10.0) to NexoBackgroundImage(url,credit,!R20BackgroundPolicy.wide(w,h)))
            }
            Log.i("NexoBackground","commons artist=$key pages=${pages.size} accepted=${photos.size} identity=$rejectedIdentity license=$rejectedLicense geometry=$rejectedSize")
        }
        // Known exact Commons category lookup; missing categories fall through to search.
        try{collect(fetch("&generator=categorymembers&gcmlimit=50&gcmtype=file&gcmtitle="+enc("Category:"+artist)+info,key),true)}catch(e:CancellationException){throw e}catch(e:Exception){Log.w("NexoBackground","commons direct category failed artist=$key",e)}
        // Return the first usable result set instead of discarding partial success on a later timeout.
        for(name in variants.take(2)){
            coroutineContext.ensureActive()
            if(photos.any{it.first<10.0})break
            try{collect(fetch("&generator=search&gsrnamespace=6&gsrlimit=40&gsrsearch="+enc(name)+info,key))}
            catch(e:CancellationException){throw e}catch(e:Exception){Log.w("NexoBackground","commons search failed artist=$key",e)}
        }
        if(photos.none{it.first<10.0})try{
            coroutineContext.ensureActive()
            val categories=fetch("&list=search&srnamespace=14&srlimit=10&srsearch="+enc(artist),key)?.optJSONObject("query").rows("search")
            val exact=categories.firstOrNull{R24Rules.artistKey(it.str("title").removePrefix("Category:"))==key}
            if(exact!=null)collect(fetch("&generator=categorymembers&gcmlimit=40&gcmtype=file&gcmtitle="+enc(exact.str("title"))+info,key),true)
        }catch(e:CancellationException){throw e}catch(e:Exception){Log.w("NexoBackground","commons category failed artist=$key",e)}
        coroutineContext.ensureActive()
        val result=photos.sortedBy{it.first}.map{it.second}.distinctBy{it.url}.take(8)
        cache.put(key,Cached(System.currentTimeMillis()+if(result.isEmpty())60_000L else 86_400_000L,result));result
    }
}
