package br.com.nexobrasil.nexoplayer.nativecore

import org.junit.Assert.*
import org.junit.Test

class NativeSmartSyncTest {
    private val start = 1_700_000_000_000L

    private fun history() = NativeSyncHistory<String>().apply {
        accept(item("Anterior", start - 60_000))
        accept(item("Nova", start))
    }

    private fun sync() = NativeSmartSync(history())

    private fun item(title: String, start: Long) = SyncTrack(title, "Artista", start, title, "arte-$title")

    @Test fun independentlyAlignsAudioAndVideoBeforeAndAtTheBoundary() {
        for (delay in listOf(0L, 2500L, 10_000L, 21_000L, 90_000L)) {
            val sync = sync()
            sync.resolve(start + delay - 100, 900, true, start - 100)
            val previous = sync.resolve(start + delay - 1, 999, true, start - 1)
            assertEquals("Anterior", previous.track?.title)
            assertEquals("arte-Anterior", previous.track?.artwork)
            val next = sync.resolve(start + delay, 1000, true, start)
            assertEquals("Nova", next.track?.title)
            assertEquals("arte-Nova", next.track?.artwork)
            assertEquals(delay.toInt() / 1000, next.status.delaySeconds)
        }
    }

    @Test fun unclockedStreamDoesNotPublishEvenAfterManyAdvances() {
        val sync = sync()
        for (position in listOf(0L, 3_000L, 20_000L, 120_000L)) {
            val result = sync.resolve(start + position, position, true, null)
            assertNull(result.track)
            assertNull(result.epoch)
            assertFalse(result.status.metadataConfirmed)
        }
    }

    @Test fun shortPdtLossUsesMediaProgressThroughBufferingAndRateChanges() {
        val sync = sync()
        sync.resolve(start, 1000, true, start - 5000, "period")
        val paused = sync.resolve(start + 40_000, 1000, false, null, "period")
        assertNull(paused.epoch)
        val slow = sync.resolve(start + 50_000, 2000, true, null, "period")
        assertEquals("Anterior", slow.track?.title)
        assertEquals(start - 4000, slow.epoch)
        val fast = sync.resolve(start + 52_000, 6000, true, null, "period")
        assertEquals("Nova", fast.track?.title)
        assertEquals(start, fast.epoch)
    }

    @Test fun reconnectPreservesMeasuredDelayAndRequiresFreshPlaybackEvidence() {
        val history = history()
        val audio = NativeSmartSync(history)
        val video = NativeSmartSync(history)
        audio.resolve(start + 20_000, 1000, true, start - 100)
        audio.resolve(start + 20_100, 1100, true, start)
        history.accept(item("Seguinte", start + 21_000))
        audio.resetPlayback()
        audio.resolve(start + 45_000, 10, true, null)
        val held = audio.resolve(start + 50_000, 5000, true, null)
        assertEquals("Nova", held.track?.title)
        assertEquals(20, held.status.delaySeconds)
        assertNull(held.epoch)
        assertFalse(held.status.metadataConfirmed)
        assertNull(video.resolve(start + 50_000, 5000, true, null).status.delaySeconds)
        val revalidated = audio.resolve(start + 51_000, 6000, true, start + 21_000)
        assertEquals("Seguinte", revalidated.track?.title)
        assertEquals(30, revalidated.status.delaySeconds)
    }

    @Test fun timedMetadataIdentifiesItsTrackWithoutPredictingTheNextTransition() {
        val history = history()
        val sync = NativeSmartSync(history)
        sync.resolve(start + 100, 1000, true, null)
        sync.timedMetadata(SyncSignal("Artista - Nova", "", 1500))
        assertNull(sync.resolve(start + 300, 1499, true, null).track)
        val heard = sync.resolve(start + 400, 1500, true, null)
        assertEquals("Nova", heard.track?.title)
        assertTrue(heard.status.metadataConfirmed)
        assertNull(heard.epoch)
        history.accept(item("Seguinte", start + 30_000))
        assertEquals("Nova", sync.resolve(start + 40_000, 40_000, true, null).track?.title)
        sync.timedMetadata(SyncSignal("Seguinte", "Artista", 41_000))
        assertEquals("Seguinte", sync.resolve(start + 41_000, 41_000, true, null).track?.title)
    }

    @Test fun embeddedSignalVetoesInconsistentHlsClock() {
        val sync = sync()
        sync.resolve(start + 20_000, 1000, true, start)
        sync.timedMetadata(SyncSignal("Anterior", "Artista", 1000))
        val mismatch = sync.resolve(start + 20_100, 1100, true, start + 100)
        assertEquals("Anterior", mismatch.track?.title)
        assertNull(mismatch.epoch)
        sync.timedMetadata(SyncSignal("Nova", "Artista", 1100))
        assertEquals(start + 200, sync.resolve(start + 20_200, 1200, true, start + 200).epoch)
    }

    @Test fun firstIcySampleCannotReleaseReadAheadMetadata() {
        val sync = sync()
        sync.resolve(start + 100, 0, true, null)
        sync.timedMetadata(SyncSignal("Nova", "Artista", 0, icy = true))
        assertNull(sync.resolve(start + 200, 100, true, null).track)
        sync.timedMetadata(SyncSignal("Nova", "Artista", 1000, icy = true))
        assertEquals("Nova", sync.resolve(start + 1100, 1000, true, null).track?.title)
    }

    @Test fun rejectsAnUnexpectedPdtJumpWithinTheSameTimeline() {
        val sync = sync()
        sync.resolve(start + 20_000, 1000, true, start - 1500)
        assertEquals("Anterior", sync.resolve(start + 20_100, 1100, true, start - 1400).track?.title)
        val jump = sync.resolve(start + 20_200, 1200, true, start + 10_000)
        assertEquals("Anterior", jump.track?.title)
        assertNull(jump.epoch)
        assertEquals("Nova", sync.resolve(start + 21_500, 2500, true, start).track?.title)
    }

    @Test fun ambiguousTitleDoesNotConfirmAnOccurrence() {
        val history = history()
        val sync = NativeSmartSync(history)
        history.accept(item("Nova", start + 30_000))
        sync.resolve(start + 40_000, 10, true, null)
        sync.timedMetadata(SyncSignal("Nova", "", 10))
        assertNull(sync.resolve(start + 41_000, 1000, true, null).track)
    }

    @Test fun clockProjectionEndsWithThePlaybackTimeline() {
        val sync = sync()
        sync.resolve(start + 1000, 900, true, start - 100, "old")
        sync.resolve(start + 1050, 950, true, start - 50, "old")
        val result = sync.resolve(start + 1100, 1000, true, null, "new")
        assertNull(result.epoch)
        assertEquals("Anterior", result.track?.title)
        assertFalse(result.status.metadataConfirmed)
    }

    @Test fun oldTimedLabelDoesNotHoldBackTheNextHlsTrack() {
        val sync = sync()
        sync.resolve(start + 10_000, 1_000, true, start - 1_000)
        sync.timedMetadata(SyncSignal("Anterior", "Artista", 1_000))
        assertEquals("Anterior", sync.resolve(start + 10_500, 1_500, true, start - 500).track?.title)
        assertEquals("Nova", sync.resolve(start + 11_000, 2_000, true, start).track?.title)
    }

    @Test fun onlyTwoConsistentTimedTransitionsCanCalibrateAnUnclockedStream() {
        val history = history().apply {
            accept(item("Terceira", start + 30_000))
            accept(item("Quarta", start + 60_000))
        }
        val sync = NativeSmartSync(history)
        sync.resolve(start, 500, true, null)
        sync.timedMetadata(SyncSignal("Anterior", "Artista", 800))
        sync.resolve(start + 1_000, 900, true, null)
        sync.timedMetadata(SyncSignal("Nova", "Artista", 5_000))
        assertNull(sync.resolve(start + 5_000, 5_000, true, null).epoch)
        sync.timedMetadata(SyncSignal("Terceira", "Artista", 35_000))
        assertNull(sync.resolve(start + 35_000, 35_000, true, null).epoch)
        val estimated = sync.resolve(start + 65_000, 65_000, true, null)
        assertEquals("Quarta", estimated.track?.title)
        assertEquals(start + 60_000, estimated.epoch)
        assertTrue(estimated.status.estimated)
        assertFalse(estimated.status.metadataConfirmed)
    }
}
