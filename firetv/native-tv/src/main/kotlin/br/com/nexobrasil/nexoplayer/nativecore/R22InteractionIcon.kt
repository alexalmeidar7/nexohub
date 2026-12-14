package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import kotlinx.coroutines.delay
import kotlin.math.*

/** Approved four-tile icon: sequential fill, connecting strokes, and reverse release. */
@Composable internal fun R22InteractionIcon(modifier:Modifier,accent:Color,enabled:Boolean){
    val progress=remember{Animatable(0f)}
    LaunchedEffect(enabled){
        progress.snapTo(0f)
        if(enabled)while(true){progress.animateTo(1f,tween(3100,easing=LinearEasing));progress.snapTo(0f);delay(450L)}
    }
    Canvas(modifier){
        val s=size.minDimension;val ox=(size.width-s)/2;val oy=(size.height-s)/2
        val p=progress.value;val tile=s*.35f;val gap=s*.13f;val start=s*.085f;val r=CornerRadius(s*.09f);val sw=s*.055f
        fun origin(i:Int)=Offset(ox+start+(i%2)*(tile+gap),oy+start+(i/2)*(tile+gap))
        fun ease(v:Float):Float{val t=v.coerceIn(0f,1f);return t*t*(3f-2f*t)}
        val join=ease((p-.38f)/.10f)*ease((.82f-p)/.12f)
        if(join>0f){for((a,b) in listOf(0 to 1,0 to 2,1 to 3,2 to 3)){
            val from=origin(a)+Offset(tile/2,tile/2);val to=origin(b)+Offset(tile/2,tile/2)
            drawLine(accent.copy(alpha=join*.82f),from,from+(to-from)*join,sw*1.7f)
        }}
        for(i in 0..3){
            val reveal=ease((p-(.04f+i*.085f))/.11f)*ease((.98f-i*.055f-p)/.13f)
            val pos=origin(i)
            if(reveal>0f){drawRoundRect(accent.copy(alpha=.19f*reveal),pos-Offset(sw*.65f,sw*.65f),Size(tile+sw*1.3f,tile+sw*1.3f),r,style=Stroke(sw*1.5f));drawRoundRect(accent.copy(alpha=.75f*reveal),pos,Size(tile,tile),r)}
            drawRoundRect(Color.White,pos,Size(tile,tile),r,style=Stroke(sw))
        }
    }
}
