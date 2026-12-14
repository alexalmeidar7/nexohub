package br.com.nexobrasil.nexoplayer.nativecore

/** Pure, deterministic rules shared by both station flavors. */
internal object R30PerformanceRules {
    fun acceptRefresh(startGeneration:Long,currentGeneration:Long,busy:Boolean):Boolean = !busy && startGeneration==currentGeneration
    fun previewIndices(candidates:List<Int>,limit:Int):Set<Int> = candidates.distinct().take(limit.coerceAtLeast(0)).toSet()
}
