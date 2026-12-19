package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp

/** Positiva is the reference for every station; never branch features by station slug. */
internal object NexoTvParity { const val enabled = true }

/** Only presentation tokens vary per station. */
internal fun nexoStationAccent(fallback: Color? = null): Color = when (BuildConfig.STATION_SLUG) {
    "positivafm" -> Color(0xFFF20D0F)
    "interativafm" -> fallback ?: Color(0xFFD5F72B)
    else -> fallback ?: Color(0xFF343434)
}
internal fun nexoStationPalette(accent: Color): List<Color> = if (BuildConfig.STATION_SLUG == "positivafm") {
    listOf(Color(0xFFDF1B22), Color(0xFF8D1E23), Color(0xFF111114))
} else listOf(accent, lerp(accent, Color.Black, .43f), Color(0xFF111114))
