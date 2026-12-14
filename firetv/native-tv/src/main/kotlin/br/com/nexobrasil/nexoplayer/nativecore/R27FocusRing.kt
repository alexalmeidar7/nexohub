package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
// Same outside stroke and gap as the R26 mini player. Apply before clipping.
internal fun Modifier.r27FocusRing(u:TvUnits,focused:Boolean,radius:Number=16,circle:Boolean=false,visualScale:Float=1f):Modifier=drawBehind{
    if(focused){
        val scale=visualScale.coerceAtLeast(.01f)
        val gap=u.space(R27Rules.FOCUS_GAP).toPx()/scale
        val width=size.width+gap*2;val height=size.height+gap*2
        val corner=if(circle)minOf(width,height)/2 else (u.space(radius).toPx()+gap).coerceAtMost(minOf(width,height)/2)
        drawRoundRect(Color.White,topLeft=Offset(-gap,-gap),size=Size(width,height),cornerRadius=CornerRadius(corner),style=Stroke(u.space(R27Rules.FOCUS_STROKE).toPx()/scale))
    }
}
