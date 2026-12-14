package br.com.nexobrasil.nexoplayer.nativecore

/** Maps elapsed realtime to server time using the existing now-playing response. */
internal class NativeServerClock {
    private data class Sample(val received: Long, val epoch: Long, val uncertainty: Long)

    @Volatile private var sample: Sample? = null

    @Synchronized
    fun observe(sent: Long, received: Long, serverReceived: Long, serverSent: Long, httpDate: Long) {
        val elapsed = received - sent
        if (elapsed < 0) return
        val processing = serverSent - serverReceived
        val next = when {
            serverReceived > 0 && processing in 0..elapsed -> {
                val network = elapsed - processing
                Sample(received, serverSent + network / 2, (network + 1) / 2)
            }
            httpDate > 0 -> Sample(received, httpDate + 500 + elapsed / 2, 500 + elapsed / 2)
            else -> return
        }
        val previous = sample
        if (previous != null && previous.received > received) return
        if (previous == null || received - previous.received > BEST_SAMPLE_AGE_MS ||
            next.uncertainty <= previous.uncertainty
        ) sample = next
    }

    fun now(elapsed: Long): Long? = sample?.let {
        val age = elapsed - it.received
        (it.epoch + age).takeIf { age in 0..MAX_SAMPLE_AGE_MS }
    }

    private companion object {
        const val BEST_SAMPLE_AGE_MS = 30_000L
        const val MAX_SAMPLE_AGE_MS = 120_000L
    }
}
