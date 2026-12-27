package br.com.nexobrasil.nexoplayer.nativecore

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalStationGatewayTest {
    private val gateway = LocalStationGateway("https://tv.example", "positivafm")

    @Test fun stationImagesBecomeFullAddressesAndTheRestStaysAsSent() {
        val path = "/housemix-gateway/v1/stations/positivafm/media/abc.png"
        val row = JSONObject().put("foto", path).put("url", "https://radio.example/live").put("other", "/housemix-gateway/v1/stations/outra/media/a.png")
            .put("list", JSONArray().put(JSONObject().put("logo_url", path))).put("active", true).put("empty", JSONObject.NULL)
        val result = gateway.absolute(row) as JSONObject
        assertEquals("https://tv.example$path", result.getString("foto"))
        assertEquals("https://tv.example$path", result.getJSONArray("list").getJSONObject(0).getString("logo_url"))
        assertEquals("https://radio.example/live", result.getString("url"))
        assertEquals("/housemix-gateway/v1/stations/outra/media/a.png", result.getString("other"))
        assertTrue(result.getBoolean("active") && result.isNull("empty"))
    }

    @Test fun lastDataOfTheStationLastsLongerThanTheCloudCopy() {
        assertEquals(86_400_000L, stationCacheMaxAgeMs(false))
        assertEquals(30L * 86_400_000L, stationCacheMaxAgeMs(true))
    }
}
