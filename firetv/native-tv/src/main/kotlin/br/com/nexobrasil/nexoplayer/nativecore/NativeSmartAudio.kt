package br.com.nexobrasil.nexoplayer.nativecore

import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.*

@UnstableApi
internal class NativeLeveler : BaseAudioProcessor() {
    private val agc = SmartAudioGain()
    private var previousGain = 1.0
    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat =
        if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat else AudioProcessor.AudioFormat.NOT_SET
    override fun onFlush() { agc.reset(); previousGain = 1.0 }
    override fun queueInput(inputBuffer: ByteBuffer) {
        val source = inputBuffer.order(ByteOrder.LITTLE_ENDIAN)
        val out = replaceOutputBuffer(source.remaining()).order(ByteOrder.LITTLE_ENDIAN)
        val channels = inputAudioFormat.channelCount.coerceAtLeast(1)
        val rate = inputAudioFormat.sampleRate.coerceAtLeast(1)
        val chunk = (rate / 50).coerceAtLeast(1) * channels
        while (source.remaining() >= 2) {
            val count = minOf(chunk, source.remaining() / 2)
            val start = source.position()
            var sum = 0.0
            var peak = 0.0
            for (i in 0 until count) {
                val v = source.getShort(start + i * 2) / 32768.0
                sum += v * v; peak = max(peak, abs(v))
            }
            val target = agc.update(sum / count, peak, count.toDouble() / (rate * channels))
            // Bound both endpoints to prevent a gain ramp from overshooting the current block.
            val peakCap = if (peak > 0.0) 0.7943282347 / peak else 4.0
            val cap = if(sum / count < 0.0001) min(1.0, peakCap) else peakCap
            val from = min(previousGain, cap)
            val to = min(target, cap)
            for (i in 0 until count) {
                val g = from + (to - from) * (i + 1) / count
                out.putShort((source.short * g).roundToInt().coerceIn(-32768, 32767).toShort())
            }
            previousGain = to
        }
        if (source.hasRemaining()) out.put(source.get())
        out.flip()
    }
}
@UnstableApi
internal class LevelingRenderers(context: Context) : DefaultRenderersFactory(context) {
    override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioTrackPlaybackParams: Boolean): AudioSink =
        DefaultAudioSink.Builder(context).setEnableFloatOutput(false).setEnableAudioTrackPlaybackParams(false)
            .setAudioProcessors(arrayOf(NativeLeveler())).build()
}

/** Lightweight RMS-based AGC, not an ITU/EBU-compliant loudness meter.
 * Gain per PCM block, with sample-peak protection and silence gating. */
internal class SmartAudioGain {
    private var power = 0.0
    private var gain = 1.0
    private var limiter = 1.0
    private var initialized = false
    fun reset() { power = 0.0; gain = 1.0; limiter = 1.0; initialized = false }
    fun update(meanSquare: Double, peak: Double, seconds: Double): Double {
        val dt = seconds.coerceIn(0.001, 0.1)
        val active = meanSquare >= 0.0001 // -40 dBFS RMS; do not amplify silence/noise.
        if (active) {
            if (!initialized) { power = meanSquare; initialized = true }
            else {
                val tau = if (meanSquare > power) 0.35 else 2.5
                power += (meanSquare - power) * (1.0 - exp(-dt / tau))
            }
            val desired = (0.126 / sqrt(power)).coerceIn(0.25, 4.0)
            val tau = if (desired < gain) 0.12 else 1.5
            gain += (desired - gain) * (1.0 - exp(-dt / tau))
        }
        // The entire current block is inspected before it is rendered.
        // -2 dBFS sample ceiling (not an oversampled true-peak limiter).
        val ceiling = 0.7943282347
        val safe = if (peak > 0.0) min(1.0, ceiling / (peak * gain)) else 1.0
        limiter = if (safe < limiter) safe else min(safe, limiter + (1.0-limiter)*(1.0-exp(-dt/0.25)))
        return gain * limiter
    }
}

// NEXO_LOCAL_V17_20261202
