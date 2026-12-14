package br.com.nexobrasil.nexoplayer.nativecore

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

class NativeProductAdTest {
    @Test fun matchesOnlyTheActiveProgramAndTrack() {
        val product = JSONObject()
            .put("placement", "product")
            .put("productType", "link")
            .put("link", "https://fixture.invalid/product")
            .put("song", "Canção da manhã")
            .put("artist", "Artista")
        val campaigns = listOf(JSONObject()
            .put("start_date", "2026-11-29")
            .put("end_date", "2026-11-30")
            .put("program_ids", JSONArray().put("program"))
            .put("media", JSONArray().put(product)))

        assertSame(product, nativeProductAd(campaigns, "2026-11-30", "program", " CANÇÃO  DA MANHÃ ", "artista"))
        assertNull(nativeProductAd(campaigns, "2026-12-01", "program", "Canção da manhã", "Artista"))
        assertNull(nativeProductAd(campaigns, "2026-11-30", "other", "Canção da manhã", "Artista"))
        assertNull(nativeProductAd(campaigns, "2026-11-30", "program", "Canção da manhã", "Other"))
        product.put("link", "javascript:alert(1)")
        assertNull(nativeProductAd(campaigns, "2026-11-30", "program", "Canção da manhã", "Artista"))
    }
}
