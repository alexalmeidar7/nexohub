package br.com.nexobrasil.nexoplayer.nativecore

internal object R23Rules {
    const val cardPitch=1190f
    fun homeShift(selected:Int)=selected.coerceAtLeast(0)*cardPitch
    fun cardOpacity(index:Int,selected:Int)=when{index<selected->.34f;index>selected->.83f;else->1f}
    fun neighborOrder(artists:List<String>,selected:String):List<String>{
        val i=artists.indexOf(selected)
        return (listOf(selected)+if(i>=0)listOfNotNull(artists.getOrNull(i+1),artists.getOrNull(i-1)) else emptyList()).filter{it.isNotBlank()}.distinct()
    }
    fun commonsLicense(license:String,requiresAttribution:Boolean,author:String):Boolean{
        val l=license.trim().lowercase(java.util.Locale.ROOT)
        val ccby=Regex("cc by [1-4]\\.[0-9]").matches(l)
        return (l in setOf("cc0","cc0 1.0","public domain")||ccby)&&(!(ccby||requiresAttribution)||author.isNotBlank())
    }
}
