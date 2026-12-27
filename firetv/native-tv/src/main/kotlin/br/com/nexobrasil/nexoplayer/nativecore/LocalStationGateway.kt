package br.com.nexobrasil.nexoplayer.nativecore

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * The station's own computer as the source of the TV: the same answers the cloud used to give, read from the
 * local database through the tunnel. Read only; a failure keeps what is already on screen.
 */
internal class LocalStationGateway(private val origin: String, private val slug: String) {
    private val base = "/housemix-gateway/v1/stations/$slug/"

    fun read(resource: String): JSONObject {
        require(resource in setOf("station", "history", "sponsors", "weather")) { "Unknown resource" }
        val connection = URL(origin + base + resource).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 6000
            connection.readTimeout = 10_000
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            check(connection.responseCode == 200) { "Station computer unavailable (HTTP ${connection.responseCode})" }
            val bytes = connection.inputStream.use { it.readBytes() }
            check(bytes.size <= 8 * 1024 * 1024) { "Station response too large" }
            return absolute(JSONObject(String(bytes, Charsets.UTF_8))) as JSONObject
        } finally {
            connection.disconnect()
        }
    }

    /** Images are sent as paths of the station; they become full addresses here. */
    internal fun absolute(value: Any?): Any? = when (value) {
        is JSONObject -> value.also { row -> row.keys().asSequence().toList().forEach { key -> row.put(key, absolute(row.opt(key))) } }
        is JSONArray -> value.also { list -> for (index in 0 until list.length()) list.put(index, absolute(list.opt(index))) }
        is String -> if (value.startsWith(base)) origin + value else value
        else -> value
    }
}

/** How long the TV may keep showing the last data it saved while the station's computer does not answer. */
internal fun stationCacheMaxAgeMs(local: Boolean): Long = if (local) 30L * 86_400_000L else 86_400_000L
