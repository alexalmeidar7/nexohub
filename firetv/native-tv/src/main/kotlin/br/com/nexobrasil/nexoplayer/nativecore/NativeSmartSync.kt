package br.com.nexobrasil.nexoplayer.nativecore

import java.text.Normalizer
import java.util.Locale

private val accents = Regex("\\p{M}+")
private val separators = Regex("[^\\p{L}\\p{N}]+")
private fun normalizedLabel(value: String) = Normalizer.normalize(value, Normalizer.Form.NFD)
    .replace(accents, "").lowercase(Locale.ROOT).replace(separators, " ").trim()

internal data class SyncTrack<T>(
    val title: String,
    val artist: String,
    val start: Long,
    val content: T,
    val artwork: String,
) {
    val titleKey = normalizedLabel(title)
    val artistKey = normalizedLabel(artist)
}

internal data class SyncSignal(val title: String, val artist: String, val position: Long, val icy: Boolean = false) {
    val titleKey = normalizedLabel(title)
    val artistKey = normalizedLabel(artist)
}

internal data class SyncStatus(
    val mode: String = "Aguardando reprodução",
    val delaySeconds: Int? = null,
    val metadataConfirmed: Boolean = false,
)

internal data class SyncResult<T>(val track: SyncTrack<T>?, val epoch: Long?, val status: SyncStatus)

/** One station's observations, shared by its independent playback sessions. */
internal class NativeSyncHistory<T> {
    private val tracks = mutableListOf<SyncTrack<T>>()
    val entries: List<SyncTrack<T>> get() = tracks

    fun accept(item: SyncTrack<T>) {
        if (item.title.isBlank()) return
        val latestStart = tracks.lastOrNull { it.start > 0 }?.start
        if (item.start > 0 && latestStart != null && item.start < latestStart) return

        val last = tracks.lastOrNull()
        if (last != null && last.title.equals(item.title, ignoreCase = true) &&
            last.artist.equals(item.artist, ignoreCase = true) &&
            (last.start == item.start || last.start == 0L || item.start == 0L)
        ) {
            tracks[tracks.lastIndex] = item.copy(
                start = item.start.takeIf { it > 0 } ?: last.start,
                artwork = item.artwork.ifBlank { last.artwork },
            )
        } else {
            tracks.add(item)
            if (tracks.size > 48) tracks.removeAt(0)
        }
    }

    fun enrich(title: String, artist: String, start: Long, artwork: String) {
        if (artwork.isBlank()) return
        val index = tracks.indexOfLast { it.title == title && it.artist == artist && it.start == start }
        if (index >= 0) tracks[index] = tracks[index].copy(artwork = artwork)
    }
}

internal class NativeSmartSync<T>(private val history: NativeSyncHistory<T> = NativeSyncHistory()) {
    private val tracks get() = history.entries
    private var shown: SyncTrack<T>? = null
    private var signal: SyncSignal? = null
    private var firstIcySample = true
    private var hlsAnchor: Pair<Long, Long>? = null
    private var lastPosition: Long? = null
    private var timeline: Any? = null
    private var lastConfirmedDelay: Long? = null

    fun resetPlayback(keepTrack: Boolean = true) {
        signal = null
        firstIcySample = true
        hlsAnchor = null
        timeline = null
        lastPosition = null
        if (!keepTrack) shown = null
    }

    fun timedMetadata(value: SyncSignal) {
        // Media3 stamps the first ICY block at the seek position. The block
        // may have been read ahead of the audio at that position.
        if (value.icy && firstIcySample) {
            firstIcySample = false
            return
        }
        if (value.title.isNotBlank()) signal = value
    }

    private fun matches(signal: SyncSignal, track: SyncTrack<T>): Boolean {
        val label = signal.titleKey
        val title = track.titleKey
        if (label.isBlank() || title.isBlank()) return false
        val artist = track.artistKey
        if (signal.artist.isNotBlank()) return label == title && signal.artistKey == artist
        return label == title || (artist.isNotBlank() && (label == "$artist $title" || label == "$title $artist"))
    }

    fun resolve(
        serverNow: Long?,
        position: Long,
        playing: Boolean,
        pdt: Long?,
        timelineId: Any? = null,
    ): SyncResult<T> {
        // HLS window positions can move backwards as segments expire. Callers
        // supply a position relative to the first period for continuity.
        if (timeline != timelineId || lastPosition?.let { position < it } == true) {
            hlsAnchor = null
            if (lastPosition != null) signal = null
        }
        timeline = timelineId
        val advanced = position > (lastPosition ?: position)
        lastPosition = position
        if (!playing) {
            return SyncResult(shown, null, SyncStatus("Aguardando reprodução", delaySeconds()))
        }
        // MetadataRenderer calls back at the sample position (ICY/ID3).
        // A matching sample identifies only that track: an initial ICY
        // sample can be emitted mid-song and cannot establish an epoch.
        val event = signal?.takeIf { it.position <= position }
        val projected = hlsAnchor?.let { (start, at) -> start + (position - at) }
        val validPdt = pdt?.takeIf { stamp ->
            stamp > 0 && serverNow != null && stamp <= serverNow &&
                (projected == null || kotlin.math.abs(stamp - projected) <= HLS_CLOCK_TOLERANCE_MS)
        }
        val epoch = when {
            validPdt != null -> validPdt
            pdt != null && serverNow != null -> null
            else -> projected?.takeIf { serverNow == null || it <= serverNow }
        }
        if (validPdt != null) hlsAnchor = validPdt to position
        val ready = epoch?.let { playedAt -> tracks.lastOrNull { it.start in 1..playedAt } }

        // A contradictory embedded label overrides the wall-clock mapping
        // until a fresh timeline or consistent label revalidates it.
        val useEpoch = epoch != null && (event == null || ready?.let { matches(event, it) } == true)
        val match = if (!useEpoch && event != null) {
            tracks.asSequence().filter { candidate ->
                (candidate.start <= 0 || serverNow == null || candidate.start <= serverNow) &&
                    matches(event, candidate)
            }.take(2).toList().singleOrNull()
        } else null
        val verified = if (useEpoch) ready else match
        if (advanced && verified != null) shown = verified
        val confirmedEpoch = epoch?.takeIf { advanced && useEpoch }
        if (confirmedEpoch != null && serverNow != null) {
            lastConfirmedDelay = serverNow - confirmedEpoch
        }
        shown?.let { old ->
            shown = tracks.lastOrNull { it.start == old.start && it.title == old.title && it.artist == old.artist } ?: old
        }
        val mode = when {
            !advanced -> "Aguardando avanço da reprodução"
            useEpoch && ready == null -> "Aguardando metadados da reprodução"
            useEpoch && validPdt != null -> "Automático · HLS"
            useEpoch -> "Automático · relógio HLS contínuo"
            match != null -> "Automático · metadados do streaming"
            else -> "Sem sincronização confirmada"
        }
        return SyncResult(shown, confirmedEpoch, SyncStatus(mode, delaySeconds(), advanced && verified != null))
    }

    private fun delaySeconds(): Int? = lastConfirmedDelay?.div(1000)?.toInt()

    private companion object {
        // Large clock changes require a fresh playback timeline. This is a
        // consistency check between PDT samples, not a presentation delay.
        const val HLS_CLOCK_TOLERANCE_MS = 250L
    }
}
