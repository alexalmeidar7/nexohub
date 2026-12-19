package br.com.nexobrasil.nexoplayer.nativecore

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.Normalizer
import java.util.Locale

/** Preview-side retry and matching; no production service change. */
internal object R20Lyrics {
    const val NOT_FOUND="Letra não encontrada para esta música."
    const val FAILED="Não foi possível consultar a letra. Tente novamente."
    private val cache=android.util.LruCache<String,String>(80)
    private val version=Regex("(?i)\\s*[\\[(][^\\])]*(?:ao vivo|live|ac[uú]stic[oa]|acoustic|remaster|vers[aã]o|version|feat\\.?|part\\.?)[^\\])]*[\\])]\\s*$|\\s+[-–—]\\s*(?:ao vivo|live|ac[uú]stic[oa]|acoustic|remaster(?:ed)?|feat\\.?|part\\.?).*$")
    fun normalize(value:String):String=Normalizer.normalize(value,Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase(Locale.ROOT).replace("&"," e ").replace(Regex("[^a-z0-9]+")," ").trim()
    fun cleanTitle(value:String):String=version.replace(value.trim(),"").trim()
    fun cleanArtist(value:String):String=value.substringBefore(" · Dados da rádio").substringBefore(" - Dados da rádio").trim()
    private fun encode(s:String)=URLEncoder.encode(s,"UTF-8")
    private fun text(row:JSONObject):String=row.optString("plainLyrics","").takeUnless{it=="null"}.orEmpty().ifBlank{row.optString("syncedLyrics","").takeUnless{it=="null"}.orEmpty().replace(Regex("\\[\\d{2}:\\d{2}(?:[.:]\\d{2,3})?\\]"),"")}.trim()
    private fun request(path:String):String {
        val connection=URL("https://lrclib.net/api/$path").openConnection() as HttpURLConnection
        try {
            connection.connectTimeout=3500;connection.readTimeout=4000;connection.instanceFollowRedirects=false
            connection.setRequestProperty("Accept","application/json");connection.setRequestProperty("User-Agent","Nexo Player TV Preview/1.0")
            val status=connection.responseCode
            if(status==404)return ""
            check(status in 200..299){"LRCLIB HTTP $status"}
            return connection.inputStream.bufferedReader(Charsets.UTF_8).use{it.readText()}
        } finally { connection.disconnect() }
    }
    private fun match(row:JSONObject,title:String,artist:String):Boolean {
        val t=normalize(cleanTitle(row.optString("trackName")))
        val a=normalize(cleanArtist(row.optString("artistName")))
        return t==normalize(cleanTitle(title))&&a==normalize(cleanArtist(artist))&&text(row).isNotBlank()
    }
    suspend fun lookup(title:String,artist:String,duration:Int,backend:suspend(String,String,Int)->JSONObject):String {
        val t=title.trim();val a=cleanArtist(artist)
        if(t.isBlank()||a.isBlank())return NOT_FOUND
        val key=normalize(t)+"|"+normalize(a)+"|"+duration
        cache.get(key)?.let{return it}
        var hadFailure=false
        val local=withContext(Dispatchers.IO){
            val variants=listOf(t,cleanTitle(t)).filter{it.isNotBlank()}.distinct()
            for(v in variants){
                try {
                    val raw=request("search?track_name=${encode(v)}&artist_name=${encode(a)}")
                    if(raw.isBlank())continue
                    val list=JSONArray(raw)
                    val matches=(0 until list.length()).mapNotNull{list.optJSONObject(it)}.filter{match(it,t,a)}
                    val best=matches.sortedWith(compareBy<JSONObject>{if(normalize(it.optString("trackName"))==normalize(t))0 else 1}.thenBy{if(duration>0)kotlin.math.abs(it.optDouble("duration",duration.toDouble())-duration) else 0.0}).firstOrNull()
                    if(best!=null)return@withContext text(best)
                }catch(e:CancellationException){throw e}catch(_:Exception){hadFailure=true}
            }
            ""
        }
        if(local.isNotBlank()){cache.put(key,local);return local}
        // Existing station service can search additional sources. Do not retry its AI-sync path repeatedly.
        try{
            val row=backend(cleanTitle(t).ifBlank{t},a,0)
            val result=text(row)
            if(row.optBoolean("success")&&result.isNotBlank()){cache.put(key,result);return result}
            if(!row.optString("error").equals("Lyrics not found",true))hadFailure=true
        }catch(e:CancellationException){throw e}catch(_:Exception){hadFailure=true}
        return if(hadFailure)FAILED else NOT_FOUND
    }
}
