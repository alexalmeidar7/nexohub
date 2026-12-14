package br.com.nexobrasil.nexoplayer.nativecore

internal object R29BackgroundRules {
    const val TTL_MS=24L*60*60*1000
    const val MAX_DISK_BYTES=96L*1024*1024
    fun orderedArtists(names:List<String>):List<String> = names.map{it.trim()}.filter{R24Rules.artistKey(it).isNotBlank()}.distinctBy{R24Rules.artistKey(it)}.take(10)
    fun scopeKey(station:String,owner:String,user:String,artist:String):String = listOf(station,owner,user,R24Rules.artistKey(artist)).joinToString( "\u001f")
    fun validAge(now:Long,created:Long):Boolean=created>0&&now>=created&&now-created<TTL_MS
    fun variant(top:Boolean)=if(top)"top" else "full"
}
