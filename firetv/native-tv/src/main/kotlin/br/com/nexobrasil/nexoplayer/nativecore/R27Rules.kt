package br.com.nexobrasil.nexoplayer.nativecore
internal object R27Rules {
    const val BANNER_MS=7000
    const val FOCUS_GAP=5f
    const val FOCUS_STROKE=1.5f
    fun nextBanner(index:Int,count:Int)=if(count<=1)0 else (index.coerceIn(0,count-1)+1)%count
    fun barFill(index:Int,current:Int,progress:Float)=when {index<current->1f;index==current->progress.coerceIn(0f,1f);else->0f}
    fun visibleCredit(raw:String):String {
        val text=raw.trim()
        if(text.startsWith("Deezer",true)&&text.contains("foto do artista",true))return ""
        return text.split(" · ").filterNot{it.equals("recorte 16:9",true)||it.equals("foto do artista",true)||it.equals("recorte",true)}.joinToString(" · ").trim()
    }
}
