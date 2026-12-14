package br.com.nexobrasil.nexoplayer.nativecore

internal object R20BackgroundPolicy {
    fun wide(w:Int,h:Int):Boolean = R24Rules.landscape(w,h)
    private fun norm(s:String)=java.text.Normalizer.normalize(s,java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase(java.util.Locale.ROOT).replace(Regex("[^a-z0-9]+")," ").trim()
    // Preview-only editorial override. Never fall back to the rejected pool for this duo.
    const val duoPhoto="https://uploads.maisgoias.com.br/2025/04/b308ce97-confira-a-agenda-de-shows-de-hugo-e-guilherme-%E2%80%93.webp.webp"
    private const val bannedImageId="ANd9GcThft-AoC4Eva5RzWtqB3ak6MUO7L9sExBJvJ89buApnnBYWLbA18XGVRaK"
    fun isDuo(artist:String)=Regex("\\bhugo (e )?guilherme\\b").containsMatchIn(norm(artist))
    fun isOverride(url:String)=url==duoPhoto
    fun allowed(artist:String,url:String):Boolean = !url.contains(bannedImageId) && (!isDuo(artist)||isOverride(url))
}
