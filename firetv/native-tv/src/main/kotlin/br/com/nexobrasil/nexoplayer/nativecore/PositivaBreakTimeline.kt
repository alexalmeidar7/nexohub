package br.com.nexobrasil.nexoplayer.nativecore

/** Positiva Smart Break: one monotonic official interval, with decoder-owned clip endings. */
internal object PositivaBreakTimeline {
    fun resolve(previous:V32BreakWindow?,start:Long,duration:Double,serverNow:Long?,elapsed:Long):V32BreakWindow? {
        if(previous!=null){
            // Do not reset the interval when repeated source reads change its start,
            // omit the timestamp, or arrive with a different clock estimate.
            val end=previous.start+kotlin.math.ceil(previous.duration*1000.0).toLong()
            if(elapsed<previous.deadline||start<end||serverNow==null)return previous
        }
        if(serverNow==null)return previous
        return V32BreakWindow.create(start,duration,serverNow,elapsed)?:previous
    }
    fun entry(durations:List<Long>,window:V32BreakWindow,elapsed:Long):NexoV20Slot? {
        val total=kotlin.math.ceil(window.duration*1000.0).toLong()
        val left=(window.deadline-elapsed).coerceIn(0L,total)
        return nexoV20Slot(durations,total-left)
    }
    fun safeOffset(offset:Long,duration:Long):Long = if(duration>0L&&offset in 0 until duration)offset else 0L
}
