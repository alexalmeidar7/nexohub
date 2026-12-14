package br.com.nexobrasil.nexoplayer.nativecore

internal const val R21_TRACK_DELAY=2000L
internal const val R21_TRACK_DURATION=4000L
internal fun r21ScheduleIndex(current:Int,delta:Int,count:Int):Int = if(count<=0)0 else (current.coerceIn(0,count-1)+delta).coerceIn(0,count-1)
