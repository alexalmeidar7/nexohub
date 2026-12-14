package br.com.nexobrasil.nexoplayer.nativecore
internal object R26Rules {
    fun canTryArtistCrop(w:Int,h:Int):Boolean=w>=640&&h>=360&&w.toDouble()/h in .75..2.40
    fun cropOffset(sourceHeight:Float,windowHeight:Float,faceTop:Float,faceBottom:Float):Float? {
        if(!listOf(sourceHeight,windowHeight,faceTop,faceBottom).all{it.isFinite()}||sourceHeight<=0f||windowHeight<=0f||windowHeight>sourceHeight||faceTop<0f||faceBottom>sourceHeight||faceBottom<=faceTop)return null
        val low=maxOf(0f,faceBottom-windowHeight);val high=minOf(sourceHeight-windowHeight,faceTop)
        if(low>high)return null
        return ((faceTop+faceBottom)/2f-windowHeight*.40f).coerceIn(low,high)
    }
}
