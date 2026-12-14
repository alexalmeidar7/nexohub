package br.com.nexobrasil.nexoplayer.nativecore

import java.text.Normalizer
import java.util.Locale
import kotlin.math.abs

internal object R24Rules {
    fun artistKey(value:String):String = Normalizer.normalize(value,Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"),"").lowercase(Locale.ROOT).replace("&"," e ")
        .replace(Regex("[^a-z0-9]+")," ").trim()
    // Never accept square or portrait photos. All accepted images are cropped, not stretched.
    fun landscape(w:Int,h:Int):Boolean = w>=320 && h>=180 && w.toDouble()/h in 1.30..2.40
    fun aspectScore(w:Int,h:Int):Double = if(landscape(w,h))abs(w.toDouble()/h-16.0/9.0) else Double.POSITIVE_INFINITY
    fun nameMatches(artist:String,text:String):Boolean {
        val key=artistKey(artist)
        return key.length>=4 && (" "+artistKey(text)+" ").contains(" "+key+" ")
    }
}
