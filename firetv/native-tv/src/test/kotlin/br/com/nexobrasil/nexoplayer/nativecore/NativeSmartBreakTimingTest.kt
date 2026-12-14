package br.com.nexobrasil.nexoplayer.nativecore

import org.junit.Assert.*
import org.junit.Test

class NativeSmartBreakTimingTest {
    private val start = 1_700_000_000_000L

    @Test fun matchesSourceBreakClock() {
        val result = smartBreakTiming(start, 430.0, start + 182_000)!!
        assertEquals(248L, result.second)
        assertEquals("04:08", formatSmartBreakTime(result.second))
        assertEquals(182f / 430f, result.first, .001f)
    }

    @Test fun requiresAConfirmedPlayheadInsideOrAfterTheBreak() {
        assertNull(smartBreakTiming(0, 430.0, start))
        assertNull(smartBreakTiming(start, 0.0, start + 1))
        assertNull(smartBreakTiming(start, 430.0, start - 1))
        assertEquals(0L, smartBreakTiming(start, 430.0, start + 430_000)!!.second)
    }

    @Test fun usesLivePlayheadWhileServerIsAheadAndSuspendsOnBuffering() {
        val history = NativeSyncHistory<String>()
        history.accept(SyncTrack("BREAK", "", start, "break", ""))
        val sync = NativeSmartSync(history)
        fun remaining(server: Long, position: Long, playing: Boolean, pdt: Long?): Long? {
            val result = sync.resolve(server, position, playing, pdt)
            return smartBreakTiming(result.track?.start ?: 0, 30.0, result.epoch ?: 0)?.second
        }
        remaining(start + 19_900, 900, true, start - 100)
        assertNull(remaining(start + 19_999, 999, true, start - 1))
        assertEquals(30L, remaining(start + 20_000, 1000, true, start))
        assertNull(remaining(start + 38_000, 1000, false, null))
        assertEquals(29L, remaining(start + 40_000, 2000, true, null))
        assertEquals(0L, remaining(start + 69_000, 31_000, true, null))
    }
}
