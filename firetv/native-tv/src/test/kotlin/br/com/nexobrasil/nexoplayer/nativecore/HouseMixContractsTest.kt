package br.com.nexobrasil.nexoplayer.nativecore

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HouseMixContractsTest {
    @Test
    fun nativeVisualAdsRespectPlacementProgrammeAndDate() {
        val campaign = JSONObject("""{"id":"a","start_date":"2026-12-01","end_date":"2026-12-12",
          "program_ids":["fm"],"media":[
            {"placement":"cover_ads","url":"https://station.example/cover"},
            {"placement":"naming_rights","url":"https://station.example/name"},
            {"placement":"splash_sponsor","url":"https://station.example/splash"}]}""")
        val rows=listOf(campaign)
        assertEquals("https://station.example/cover",nativeVisualAd(rows,"cover_ads","2026-12-12","fm",0L).str("url"))
        assertEquals("https://station.example/name",nativeVisualAd(rows,"naming_rights","2026-12-12","fm",0L).str("url"))
        assertEquals("https://station.example/splash",nativeVisualAd(rows,"splash_sponsor","2026-12-12","fm",0L).str("url"))
        assertNull(nativeVisualAd(rows,"cover_ads","2026-12-13","fm",0L))
        assertNull(nativeVisualAd(rows,"cover_ads","2026-12-12","other",0L))
    }

    @Test
    fun gatewayScheduleReplacesTimesAndRetainsAssetsOnlyForTheConfirmedStation() {
        val owner = "12345678-1234-1234-1234-123456789012"
        val program = "87654321-4321-4321-4321-210987654321"
        val payload = JSONObject("""{"userId":"$owner","currentProgram":{"id":"old"},"programas":[
            {"id":"$program","horario_inicio":"07:00","thumb":"/capa.png"},{"id":"old"}
        ]}""")
        val schedule = JSONObject("""{"slug":"positivafm","userId":"$owner","epoch":"1","cursor":"2","programs":[
            {"id":"$program","nome":"FM","horario_inicio":"08:00","horario_fim":"09:00",
             "dias_semana":["Segunda"],"variavel":false,"data_variavel":null}
        ]}""")
        val before = payload.toString()
        assertFalse(applyGatewaySchedule(payload, "interativa", schedule))
        assertEquals(before, payload.toString())
        assertTrue(applyGatewaySchedule(payload, "positivafm", schedule))
        val rows = payload.getJSONArray("programas")
        assertEquals(1, rows.length())
        assertEquals("08:00", rows.getJSONObject(0).getString("horario_inicio"))
        assertEquals("/capa.png", rows.getJSONObject(0).getString("thumb"))
        assertFalse(payload.has("currentProgram"))
    }
    @Test
    fun bootstrapKeepsOnlyUsableChannelsFromTheStation() {
        val result = StationBootstrap.fromJson(JSONObject("""
            {"userId":"station","empresa":{"nome":"Positiva FM","logo":null},"channels":[
              {"id":"first","user_id":"station","active":true,"name":"Áudio","type":"audio_live","url":"https://radio.example/live"},
              {"id":"foreign","user_id":"other","active":true,"name":"Outra rádio","type":"audio_live","url":"https://radio.example/listen"},
              {"id":"inactive","user_id":"station","active":false,"name":"Inativo","type":"audio_live","url":"https://radio.example/old"},
              {"id":"invalid","user_id":"station","active":true,"name":"Sem sinal","type":"audio_live","url":null},
              {"id":"missing-active","user_id":"station","name":"Sem atividade confirmada","type":"audio_live","url":"https://radio.example/unknown"},
              {"id":"missing-owner","active":true,"name":"Sem proprietário","type":"audio_live","url":"https://radio.example/unowned"}
            ]}
        """.trimIndent()))
        assertEquals("station", result.ownerId)
        assertEquals("Positiva FM", result.name)
        assertNull(result.logoUrl)
        assertEquals(listOf("first"), result.channels.map { it.id })
    }

    @Test
    fun claimedProfileIsOnlyDisplayDataEvenWhenAccountWasLinked() {
        val result = PairingStatus.fromJson(JSONObject("""
            {"ok":true,"row":{"status":"claimed","paired_user_id":"listener","paired_email":"listener@example.org",
              "paired_name":"Ouvinte","paired_avatar":null}}
        """.trimIndent()))
        assertEquals(PairingStatus.ClaimedProfile("Ouvinte", null, guest = false), result)
    }

    @Test
    fun statusSeparatesGuestExpiryAndFailures() {
        fun parse(json: String) = PairingStatus.fromJson(JSONObject(json))
        assertEquals(PairingStatus.ClaimedProfile(null, null, guest = true),
            parse("""{"ok":true,"row":{"status":"claimed","paired_user_id":null,"paired_email":null}}"""))
        assertEquals(PairingStatus.Pending("2026-11-18T17:00:00Z"),
            parse("""{"ok":true,"row":{"status":"pending","expires_at":"2026-11-18T17:00:00Z"}}"""))
        assertEquals(PairingStatus.Expired, parse("""{"ok":true,"row":{"status":"expired"}}"""))
        assertEquals(PairingStatus.Unavailable("not_found"), parse("""{"ok":false,"reason":"not_found"}"""))
    }
}
