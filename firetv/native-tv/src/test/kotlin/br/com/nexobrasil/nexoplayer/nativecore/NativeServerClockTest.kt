package br.com.nexobrasil.nexoplayer.nativecore

import org.junit.Assert.*
import org.junit.Test

class NativeServerClockTest {
    private val epoch = 1_700_000_000_000L

    @Test fun removesServerProcessingTimeAndUsesMonotonicElapsedTime() {
        val clock = NativeServerClock()
        assertNull(clock.now(100))
        clock.observe(100, 410, epoch, epoch + 300, -1)
        assertEquals(epoch + 305, clock.now(410))
        assertEquals(epoch + 505, clock.now(610))
        assertNull(clock.now(120_411))
    }

    @Test fun prefersLowLatencySampleOverNoisyFallback() {
        val clock = NativeServerClock()
        clock.observe(100, 200, epoch, epoch + 80, -1)
        clock.observe(300, 2_000, 0, 0, epoch)
        assertEquals(epoch + 1890, clock.now(2_000))
    }
}
