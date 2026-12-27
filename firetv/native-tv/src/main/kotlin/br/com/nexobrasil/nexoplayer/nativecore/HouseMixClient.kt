package br.com.nexobrasil.nexoplayer.nativecore

import android.net.Uri
import android.os.SystemClock
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class HouseMixClient(supabaseOrigin: String, internal val publishableKey: String) {
    private val serverClock = NativeServerClock()
    internal fun serverNowMs(): Long? = serverClock.now(SystemClock.elapsedRealtime())

    internal val origin = Uri.parse(supabaseOrigin).also {
        require(it.scheme == "https" && it.host != null && it.encodedUserInfo == null)
    }

    private val localStation: LocalStationGateway? =
        if (BuildConfig.STATION_SLUG in BuildConfig.GATEWAY_LOCAL_STATIONS.split(",")) LocalStationGateway(BuildConfig.GATEWAY_ORIGIN, BuildConfig.STATION_SLUG) else null
    internal val readsStationComputer: Boolean get() = localStation != null
    private suspend fun fromStation(resource: String): JSONObject? = localStation?.let { source -> withContext(Dispatchers.IO) { source.read(resource) } }

    suspend fun stationPayload(slug: String): JSONObject = fromStation("station")?.let(::r28ScopedPayload) ?: coroutineScope {
        val schedule = if (slug in BuildConfig.GATEWAY_SCHEDULE_STATIONS.split(",") &&
            Regex("[a-z0-9][a-z0-9-]{1,62}").matches(slug)) async { gatewaySchedule(slug) } else null
        val payload = function("public-player-data", body = JSONObject().put("slug", slug))
        schedule?.await()?.let { applyGatewaySchedule(payload, slug, it) }
        r28ScopedPayload(payload)
    }

    private suspend fun gatewaySchedule(slug: String): JSONObject? = withContext(Dispatchers.IO) {
        try {
            val endpoint = BuildConfig.GATEWAY_ORIGIN + "/housemix-gateway/v1/stations/" + slug + "/schedule"
            val connection = URL(endpoint).openConnection() as HttpURLConnection
            try {
                connection.connectTimeout = 2000
                connection.readTimeout = 2500
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                if (connection.responseCode != 200) return@withContext null
                val bytes = connection.inputStream.use { input ->
                    val buffer = ByteArray(65_537)
                    var count = 0
                    while (count < buffer.size) {
                        val read = input.read(buffer, count, buffer.size - count)
                        if (read < 0) break
                        count += read
                    }
                    if (count == buffer.size) return@withContext null
                    String(buffer, 0, count, Charsets.UTF_8)
                }
                JSONObject(bytes)
            } finally {
                connection.disconnect()
            }
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            null
        }
    }

    suspend fun station(slug: String): StationBootstrap = StationBootstrap.fromJson(stationPayload(slug))

    internal fun gatewayUrl(slug:String, resource:String):String? {
        if(slug !in BuildConfig.GATEWAY_STATIONS.split(",")) return null
        check(BuildConfig.GATEWAY_ORIGIN.isNotBlank()) { "Gateway not configured" }
        require(Regex("[a-z0-9-]{2,63}").matches(slug) && resource in listOf("music","events"))
        return BuildConfig.GATEWAY_ORIGIN + "/housemix-gateway/v1/stations/" + slug + "/" + resource
    }

    suspend fun nowPlaying(slug: String): JSONObject {
        val endpoint=gatewayUrl(slug,"music") ?: return function("public-player-data", body=JSONObject().put("slug",slug).put("section","now_playing"))
        return withContext(Dispatchers.IO){
            val c=URL(endpoint).openConnection() as HttpURLConnection
            try{
                c.connectTimeout=4000;c.readTimeout=5000;c.instanceFollowRedirects=false;c.useCaches=false
                val sent=SystemClock.elapsedRealtime()
                check(c.responseCode==200){"Gateway unavailable"}
                val data=JSONObject(c.inputStream.bufferedReader(Charsets.UTF_8).use{it.readText()})
                check(data.optString("slug")==slug && data.optString("epoch").toLongOrNull()?.let{it>0}==true)
                check(data.optString("plan") in listOf("A","B","C") && data.has("available"))
                serverClock.observe(sent,SystemClock.elapsedRealtime(),data.optLong("serverReceivedAt"),data.optLong("serverSentAt"),c.getHeaderFieldDate("Date",-1L))
                data
            }finally{c.disconnect()}
        }
    }

    suspend fun recentMusic(stationId: String): JSONObject =
        fromStation("history") ?: function("public-music-history", query = mapOf("user_id" to stationId, "limit" to "50"))

    suspend fun pairingStatus(code: String, deviceSessionId: String): PairingStatus =
        PairingStatus.fromJson(
            function("tv-pair-status", body = JSONObject().put("code", code).put("tvSessionId", deviceSessionId))
        )

    suspend fun campaigns(ownerId: String): JSONObject {
        val slug=BuildConfig.STATION_SLUG
        if(slug !in BuildConfig.GATEWAY_CAMPAIGN_STATIONS.split(","))
            return function("public-player-ads", query = mapOf("radio_id" to ownerId))
        return withContext(Dispatchers.IO){
            val path="/housemix-gateway/v1/stations/"+slug+"/campaigns"
            val connection=URL(BuildConfig.GATEWAY_ORIGIN+path).openConnection() as HttpURLConnection
            try{
                connection.connectTimeout=2500
                connection.readTimeout=10000
                connection.instanceFollowRedirects=false
                connection.useCaches=false
                check(connection.responseCode==200){"Campanhas locais indisponíveis."}
                val result=JSONObject(connection.inputStream.bufferedReader(Charsets.UTF_8).use{it.readText()})
                check(result.str("userId")==ownerId)
                fun normalize(row: JSONObject,field: String){
                    val value=row.optString(field)
                    row.put(field,if(value.startsWith(path+"/media/"))BuildConfig.GATEWAY_ORIGIN+value else "")
                }
                for(campaign in result.rows("campaigns")){
                    for(media in campaign.rows("media")){
                        for(field in listOf("url","backgroundUrl","productImage"))normalize(media,field)
                        media.put("localCampaignId",campaign.str("id"))
                    }
                    val sbs=campaign.optJSONObject("smartBreakSbs")
                    for(group in listOf("entry","exit"))for(clip in sbs.rows(group))normalize(clip,"url")
                }
                result
            }finally{connection.disconnect()}
        }
    }

    suspend fun sponsors(ownerId: String, date: String, day: String, time: String): JSONObject =
        fromStation("sponsors") ?: function("public-cenario-data", query = mapOf("uid" to ownerId, "date" to date, "day" to day, "time" to time))

    suspend fun weather(ownerId: String,location:JSONObject?=null): JSONObject {
        val body=JSONObject().put("action","forecast").put("forecast_days",8)
        val lat=location?.optDouble("lat",Double.NaN)?:Double.NaN
        val lon=location?.optDouble("lon",Double.NaN)?:Double.NaN
        body.put("user_id",ownerId)
        if(lat.isFinite()&&lon.isFinite()&&lat in -90.0..90.0&&lon in -180.0..180.0) body.put("lat",lat).put("lon",lon)
        suspend fun requestWeather(b:JSONObject):JSONObject=try{if(localStation==null)function("fetch-weather",body=b) else if(b.has("lat"))JSONObject() else fromStation("weather")?:JSONObject()}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoWeather","forecast request failed",e);JSONObject()}
        fun valid(r:JSONObject)=r.optBoolean("ok")&&r.optJSONObject("data")?.optJSONObject("current")!=null&&r.optJSONObject("data")?.optJSONObject("daily")!=null
        val first=requestWeather(body)
        if(valid(first))return first
        if(lat.isFinite()&&lon.isFinite()&&lat in -90.0..90.0&&lon in -180.0..180.0){
            try {
                val direct=withContext(Dispatchers.IO){
                    val url=URL("https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&current=temperature_2m,relative_humidity_2m,weather_code,apparent_temperature,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,weather_code,relative_humidity_2m_max,wind_speed_10m_max&timezone=auto&forecast_days=7")
                    val c=url.openConnection() as HttpURLConnection
                    try{c.connectTimeout=8000;c.readTimeout=10000;check(c.responseCode in 200..299);JSONObject(c.inputStream.bufferedReader().use{it.readText()})}finally{c.disconnect()}
                }
                val response=JSONObject().put("ok",true).put("data",direct)
                if(valid(response))return response
            }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){android.util.Log.w("NexoWeather","direct fallback failed",e)}
        }
        val station=requestWeather(JSONObject().put("action","forecast").put("forecast_days",7).put("user_id",ownerId))
        android.util.Log.w("NexoWeather", "station forecast valid="+valid(station)+" error="+station.str("error"))
        return station
    }
    suspend fun lyrics(title:String,artist:String,duration:Int=0):String {
        return R20Lyrics.lookup(title,artist,duration){song,performer,seconds->
            val body=JSONObject().put("title",song).put("artist",performer)
            if(seconds>0)body.put("duration",seconds)
            // The extra lyrics service only existed in the cloud; the public library above was already searched.
            if(localStation!=null)JSONObject().put("error","Lyrics not found") else function("fetch-lyrics",body=body)
        }
    }
    suspend fun geocode(city:String):JSONObject=if(localStation!=null)withContext(Dispatchers.IO){
        val c=URL("https://geocoding-api.open-meteo.com/v1/search?count=20&language=pt&format=json&name="+java.net.URLEncoder.encode(city,"UTF-8")).openConnection() as HttpURLConnection
        try{c.connectTimeout=6000;c.readTimeout=8000;check(c.responseCode==200);JSONObject(c.inputStream.bufferedReader(Charsets.UTF_8).use{it.readText()})}finally{c.disconnect()}
    } else function("fetch-weather",body=JSONObject().put("action","geocode").put("query",city).put("count",20))


    internal suspend fun function(
        name: String,
        query: Map<String, String> = emptyMap(),
        body: JSONObject? = null,
    ): JSONObject = withContext(Dispatchers.IO) {
        val builder = origin.buildUpon().appendPath("functions").appendPath("v1").appendPath(name)
        query.forEach { (key, value) -> builder.appendQueryParameter(key, value) }
        val connection = URL(builder.build().toString()).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = if (body == null) "GET" else "POST"
            val liveRead=name=="public-player-data"&&body?.optString("section")=="now_playing"
            connection.connectTimeout = if(liveRead)4_000 else 8_000
            connection.readTimeout = if(liveRead)5_000 else 10_000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("apikey", publishableKey)
            connection.setRequestProperty("Authorization", "Bearer $publishableKey")
            connection.setRequestProperty("Accept", "application/json")
            connection.useCaches=false
            connection.setRequestProperty("Cache-Control","no-cache, no-store")
            val sent = SystemClock.elapsedRealtime()
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            check(status in 200..299) { "House Mix request failed ($name, HTTP $status)" }
            val json = JSONObject(connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() })
            if (liveRead) {
                serverClock.observe(
                    sent,
                    SystemClock.elapsedRealtime(),
                    json.optLong("serverReceivedAt"),
                    json.optLong("serverSentAt"),
                    connection.getHeaderFieldDate("Date", -1L),
                )
            }
            json
        } finally {
            connection.disconnect()
        }
    }
}
