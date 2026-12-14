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
    val estimated: Boolean = false,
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

/** V35: playback clock first; learn only from real timed track transitions. */
internal class NativeSmartSync<T>(private val history: NativeSyncHistory<T> = NativeSyncHistory()) {
    private val tracks get() = history.entries
    private var shown: SyncTrack<T>? = null
    private var signal: SyncSignal? = null
    private var firstIcySample = true
    private var hlsAnchor: Pair<Long, Long>? = null
    private var lastPosition: Long? = null
    private var timeline: Any? = null
    private var lastConfirmedDelay: Long? = null
    private var canReanchor = true
    private var hlsConflict = false
    private var checkedSignal: SyncSignal? = null
    private var sampledSignal: SyncSignal? = null
    private var previousLabel: Pair<String,String>? = null
    private var previousOffset: Long? = null
    private var learnedOffset: Long? = null
    private var learnedAt = 0L

    fun resetPlayback(keepTrack: Boolean = true) {
        signal = null
        firstIcySample = true
        hlsAnchor = null
        timeline = null
        lastPosition = null
        canReanchor = true
        hlsConflict = false
        checkedSignal = null
        sampledSignal = null
        previousLabel = null
        previousOffset = null
        learnedOffset = null
        learnedAt = 0L
        if (!keepTrack) {
            shown = null
            lastConfirmedDelay = null
        }
    }

    fun timedMetadata(value: SyncSignal) {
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

    private fun at(epoch: Long): SyncTrack<T>? = tracks.lastOrNull { it.start in 1..epoch }
    private fun delaySeconds(): Int? = lastConfirmedDelay?.div(1000)?.toInt()

    fun resolve(serverNow: Long?, position: Long, playing: Boolean, pdt: Long?, timelineId: Any? = null): SyncResult<T> {
        if (lastPosition != null && (timeline != timelineId || position < lastPosition!!)) resetPlayback()
        timeline = timelineId
        val advanced = lastPosition?.let { position > it } ?: false
        lastPosition = position
        if (!playing) return SyncResult(shown, null, SyncStatus(delaySeconds = delaySeconds()))

        val event = signal?.takeIf { it.position <= position }
        val projected = hlsAnchor?.let { (epoch, at) -> epoch + position - at }
        val validPdt = pdt?.takeIf { it > 0 && (serverNow == null || it <= serverNow) }
        // Reject a clock jump while keeping the last coherent anchor for recovery.
        val consistentPdt = validPdt?.takeIf { projected == null || kotlin.math.abs(it - projected) <= 1_000L }
        if (consistentPdt != null) hlsAnchor = consistentPdt to position
        if (!advanced) return SyncResult(shown, null, SyncStatus(delaySeconds = delaySeconds()))
        val hlsEpoch = consistentPdt ?: projected?.takeIf { pdt == null && (serverNow == null || it <= serverNow) }
        val unique = event?.let { e -> tracks.filter { matches(e, it) && (serverNow == null || it.start <= serverNow) }.singleOrNull() }

        // Compare a marker at its original playback position, not at the current
        // position. Otherwise an old ICY/ID3 label blocks the next HLS track.
        if (event != null && hlsEpoch != null && checkedSignal != event) {
            val atMarker = at(hlsEpoch - (position - event.position))
            if (atMarker != null) {
                hlsConflict = !matches(event, atMarker)
                checkedSignal = event
            }
        }

        // The first observed label might be mid-song. Only subsequent distinct
        // transitions can calibrate. Require two consistent samples; a repeated
        // or ambiguous song cannot establish a new epoch.
        if (event != null && sampledSignal != event && unique != null) {
            sampledSignal = event
            val label = unique.titleKey to unique.artistKey
            if (previousLabel != null && previousLabel != label && unique.start > 0L && serverNow != null && serverNow - unique.start in 0L..120000L) {
                val offset = unique.start - event.position
                val prior = previousOffset
                learnedOffset = if (prior != null && kotlin.math.abs(prior - offset) <= 1500L) (prior + offset) / 2L else null
                previousOffset = offset
                learnedAt = event.position
            }
            previousLabel = label
        }
        val learnedEpoch = learnedOffset?.let { it + position }?.takeIf {
            position - learnedAt in 0L..180000L && serverNow != null && serverNow - it in 0L..120000L
        }
        val hlsTrack = hlsEpoch?.takeUnless { hlsConflict }?.let(::at)
        val estimatedTrack = learnedEpoch?.let(::at)?.takeIf { candidate ->
            // Never advance beyond a contradictory fresh embedded marker.
            event == null || position - event.position > 2500L || matches(event, candidate)
        }
        val markerTrack = unique?.takeIf { position - event.position <= 2500L || estimatedTrack == null || estimatedTrack.start == it.start }
        val verified = hlsTrack ?: markerTrack
        val candidate = verified ?: estimatedTrack
        // Within one continuous playback session, stale server observations cannot
        // rewind an already displayed play. A real seek/reset allows a new anchor.
        val accepted = candidate?.takeIf { next -> canReanchor || (shown?.let { it.start <= 0L || next.start <= 0L || next.start >= it.start } ?: true) }
        if (accepted != null) { shown = accepted; canReanchor = false }
        shown?.let { old -> shown = tracks.lastOrNull { it.start == old.start && it.title == old.title && it.artist == old.artist } ?: old }
        val epoch = if (accepted != null && hlsTrack != null) hlsEpoch else if (accepted != null && verified == null) learnedEpoch else null
        val delay = if (epoch != null && serverNow != null) (serverNow - epoch).coerceAtLeast(0L) else null
        if (accepted != null && hlsTrack != null && delay != null) lastConfirmedDelay = delay
        val confirmed = accepted != null && verified != null
        val estimated = accepted != null && verified == null
        val mode = when {
            confirmed && hlsTrack != null -> "Automático · relógio HLS"
            confirmed -> "Automático · metadados do streaming"
            estimated -> "Estimado · relógio calibrado"
            else -> "Aguardando sinal de sincronização"
        }
        return SyncResult(shown, epoch, SyncStatus(mode, delay?.div(1_000)?.toInt() ?: delaySeconds(), confirmed, estimated))
    }
}
