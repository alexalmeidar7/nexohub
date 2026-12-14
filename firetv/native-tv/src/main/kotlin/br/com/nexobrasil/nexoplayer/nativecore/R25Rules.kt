package br.com.nexobrasil.nexoplayer.nativecore
internal object R25Rules {
    fun upward(old:Long?,next:Long?,clock:Boolean=false):Boolean = old==null||next==null||next>=old||(clock&&old>23*3600&&next<3600)
    fun changedDigitDelays(old:String,next:String):Map<Int,Int> = next.indices.reversed().filter{next[it].isDigit()&&old.getOrNull(it)!=next[it]}.mapIndexed{order,index->index to order*120}.toMap()
    fun digitDelay(value:String,index:Int):Int = value.drop(index+1).count{it.isDigit()}*120
}
