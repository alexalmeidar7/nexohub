package br.com.nexobrasil.nexoplayer.nativecore

internal object R20BackgroundPolicy {
    fun wide(w:Int,h:Int):Boolean = w>0 && h>0 && w.toFloat()/h in 1.65f..1.95f
    private fun norm(s:String)=java.text.Normalizer.normalize(s,java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase(java.util.Locale.ROOT).replace(Regex("[^a-z0-9]+")," ").trim()
    // Until the replacement is visually approved, never rotate any old candidate for this duo.
    private val approvedHugoGuilherme=emptySet<String>()
    // Reference received in R20: not approved as a replacement (thumbnail unverified).
    private const val unverifiedImageId="ANd9GcThft-AoC4Eva5RzWtqB3ak6MUO7L9sExBJvJ89buApnnBYWLbA18XGVRaK"
    fun allowed(artist:String,url:String):Boolean {
        if(url.contains(unverifiedImageId))return false
        val key=norm(artist)
        return !Regex("\\bhugo (e )?guilherme\\b").containsMatchIn(key) || url.substringBefore("?") in approvedHugoGuilherme
    }
}
