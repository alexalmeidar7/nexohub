package br.com.nexobrasil.nexoplayer.nativecore
internal object R28Rules {
    fun ownedActive(owner:String,rowOwner:String?,active:Boolean):Boolean = owner.isNotBlank() && rowOwner==owner && active
    fun blackBadge(slug:String):Boolean=slug=="interativafm"
    fun deezerHost(host:String):Boolean { val h=host.lowercase(java.util.Locale.ROOT);return h=="dzcdn.net"||h.endsWith(".dzcdn.net")||h=="deezer.com"||h.endsWith(".deezer.com") }
}
