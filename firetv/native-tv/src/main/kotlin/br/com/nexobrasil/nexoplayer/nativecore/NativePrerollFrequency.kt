package br.com.nexobrasil.nexoplayer.nativecore

/** Audio and video share one first eligible ad and the existing 15-min budget.
 * Never count a failed download as an impression or interrupt live by timer. */
internal class NativePrerollFrequency {
    private data class Budget(var lastAdAt:Long=0L,var lastChannel:String="",var fromHome:Boolean=true)
    private val shared=Budget()
    private fun get(placement:String)=shared
    fun eligible(placement:String,channel:String,now:Long):Boolean{
        val state=get(placement)
        return state.lastAdAt==0L||(!state.fromHome&&state.lastChannel.isNotBlank()&&state.lastChannel!=channel&&now-state.lastAdAt>=900000L)
    }
    fun enter(placement:String,channel:String){val b=get(placement);b.lastChannel=channel;b.fromHome=false}
    fun played(placement:String,now:Long){if(placement.isNotBlank())get(placement).lastAdAt=now}
    fun home(){shared.fromHome=true}
}

// NEXO_LOCAL_V18_20261202
