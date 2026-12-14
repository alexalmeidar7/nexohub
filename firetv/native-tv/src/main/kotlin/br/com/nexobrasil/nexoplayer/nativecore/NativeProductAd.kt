package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.tv.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import coil.compose.AsyncImage
import org.json.JSONObject
import java.net.URI
import java.text.Normalizer
import java.util.Locale

private fun trackPart(value: String): String =
    Normalizer.normalize(value, Normalizer.Form.NFC).trim().replace(Regex("\\s+"), " ").lowercase(Locale.ROOT)

internal fun nativeProductAd(campaigns: List<JSONObject>, date: String, program: String, song: String, artist: String): JSONObject? {
    val title = trackPart(song)
    val performer = trackPart(artist)
    if (title.isEmpty() || performer.isEmpty()) return null
    return campaigns.asSequence()
        .filter { date in it.str("start_date")..it.str("end_date") && (it.strings("program_ids").isEmpty() || program in it.strings("program_ids")) }
        .flatMap { it.rows("media").asSequence() }
        .firstOrNull { media ->
            media.str("placement") == "product" && trackPart(media.str("song")) == title &&
                trackPart(media.str("artist")) == performer && runCatching {
                    val link = URI(media.str("link"))
                    link.scheme?.lowercase(Locale.ROOT) in setOf("http", "https") && !link.host.isNullOrBlank()
                }.getOrDefault(false)
        }
}

@Composable
internal fun NativeProductAd(media: JSONObject) {
    val linkMode = media.str("productType") == "link"
    val reportStaticAd=LocalNativeAdMetric.current
    val campaign=media.str("localCampaignId")
    LaunchedEffect(campaign){if(campaign.isNotBlank())reportStaticAd("product",campaign,"impression")}
    TvViewport { u ->
        Box(Modifier.fillMaxSize()) {
            Row(
                Modifier.align(Alignment.BottomEnd).padding(end = u.space(88), bottom = u.space(210))
                    .widthIn(max = u.space(470)).background(Color(0xe6222226), u.round(18)).padding(u.space(14)),
                horizontalArrangement = Arrangement.spacedBy(u.space(12)),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!linkMode) {
                    AsyncImage(safeImage(media.str("url")), null, Modifier.size(u.space(84)).clip(u.round(8)))
                }
                Column(Modifier.weight(1f)) {
                    if (linkMode) Text(media.str("linkLine1").ifBlank { "Acesse" }, color = Color.White, style = u.referenceText(14))
                    Text(media.str(if (linkMode) "linkLine2" else "productName"), color = Color.White, style = u.referenceText(20, 700), maxLines = 2)
                    Text(media.str(if (linkMode) "linkDescription" else "productDescription"), color = Color.White, style = u.referenceText(14), maxLines = 2)
                    if (!linkMode) Text(media.str("productPrice"), color = Color.White, style = u.referenceText(18, 700))
                }
                NativeQr(media.str("link"), Modifier.size(u.space(90)))
            }
        }
    }
}
