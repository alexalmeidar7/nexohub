package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import kotlinx.coroutines.delay

@Composable internal fun rememberInteractivePrompt(eligible:Boolean,inputSerial:Int):State<Boolean>{
    val visible=remember{mutableStateOf(false)}
    LaunchedEffect(eligible,inputSerial){
        visible.value=false
        if(eligible)while(true){
            delay(90000L)
            visible.value=true
            delay(10000L)
            visible.value=false
            delay(0)
            // Start-to-start interval is 90 seconds.
            while(true){delay(80000L);visible.value=true;delay(10000L);visible.value=false}
        }
    }
    return visible
}

@Composable internal fun NativeInteractionInvitation(u:TvUnits,accent:Color,modifier:Modifier,visible:Boolean=true){
    val scale by animateFloatAsState(if(visible)1f else 0f,tween(650,easing=FastOutSlowInEasing),label="inviteScale")
    val rotation=remember{Animatable(0f)}
    LaunchedEffect(visible){if(visible){rotation.snapTo(0f);while(true){rotation.animateTo(-360f,tween(14000,easing=LinearEasing));rotation.snapTo(0f)}}}
    val red=if(BuildConfig.STATION_SLUG=="positivafm")Color(0xFFF20D0F)else accent
    Canvas(modifier.graphicsLayer{scaleX=scale;scaleY=scale;alpha=scale}){
        val r=size.minDimension/2f
        drawCircle(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(androidx.compose.ui.graphics.lerp(red,Color.White,.14f),red,androidx.compose.ui.graphics.lerp(red,Color.Black,.30f))),radius=r*.98f)
        drawCircle(Color.White.copy(alpha=.32f),radius=r*.965f,style=androidx.compose.ui.graphics.drawscope.Stroke(r*.018f))
        drawCircle(Color(0xFF18181A),radius=r*.64f)
        drawCircle(Color.Black.copy(alpha=.45f),radius=r*.645f,style=androidx.compose.ui.graphics.drawscope.Stroke(r*.026f))
        drawIntoCanvas{canvas->
            val c=canvas.nativeCanvas
            val p=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply{color=android.graphics.Color.WHITE;textSize=r*.166f;typeface=android.graphics.Typeface.create("sans-serif-medium",android.graphics.Typeface.NORMAL)}
            val text="P A R T I C I P E   •   C O N T E Ú D O   I N T E R A T I V O   •   "
            val radius=r*.78f
            val circumference=2f*Math.PI.toFloat()*radius
            p.textScaleX=(circumference*.97f/p.measureText(text)).coerceIn(.70f,1.15f)
            val path=android.graphics.Path().apply{addCircle(center.x,center.y,radius,android.graphics.Path.Direction.CW)}
            c.save();c.rotate(rotation.value,center.x,center.y);c.drawTextOnPath(text,path,0f,0f,p);c.restore()
        }
    }
}

@Composable internal fun rememberVideoPrompt(eligible:Boolean,busy:Boolean):State<Boolean>{
    val visible=remember{mutableStateOf(false)}
    val active by rememberUpdatedState(busy)
    LaunchedEffect(eligible){
        visible.value=false
        if(eligible){
            delay(10000L)
            var duration=30000L
            while(true){
                visible.value=true
                delay(duration)
                while(active)delay(250L)
                visible.value=false
                delay(240000L-duration)
                duration=20000L
            }
        }
    }
    return visible
}

// NEXO_COMPACT_V2

// NEXO_LOCAL_V21_20261202
