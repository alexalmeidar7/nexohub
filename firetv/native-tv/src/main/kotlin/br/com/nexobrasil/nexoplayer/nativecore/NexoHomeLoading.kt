package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.runtime.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage

@Composable internal fun NexoHomeLoading(u:TvUnits,includeHeader:Boolean=true){
    if(includeHeader){NexoSkeleton(u,u.at(100,63,90,90),14);NexoSkeleton(u,u.at(214,70,400,76),16);NexoSkeleton(u,u.at(1512,76,56,56),30);NexoSkeleton(u,u.at(1592,76,230,56),30)}
    NexoSkeleton(u,u.at(96,254,102,432),52)
    repeat(5){NexoSkeleton(u,u.at(112,272+80*it,70,70),38)}
    Column(u.at(265,272,505,340),verticalArrangement=Arrangement.spacedBy(u.space(14))){NexoProgramLoading(u);NexoSkeleton(u,Modifier.size(u.space(54)),28)}
    NexoSkeleton(u,u.at(1152,165,768,880),24)
    NexoSkeleton(u,u.at(400,900,1120,140),14)
    NexoSkeleton(u,u.at(1737,934,76,76),40)
}
@Composable internal fun NexoProgramLoading(u:TvUnits){
    NexoSkeleton(u,Modifier.size(u.space(110),u.space(34)),10)
    NexoSkeleton(u,Modifier.fillMaxWidth().height(u.space(40)))
    NexoSkeleton(u,Modifier.width(u.space(185)).height(u.space(25)))
    NexoSkeleton(u,Modifier.width(u.space(265)).height(u.space(28)))
}
@Composable internal fun NexoHomeImage(u:TvUnits,model:Any?,modifier:Modifier,round:Int,scale:ContentScale){
    var loading by remember(model){mutableStateOf(model!=null)}
    Box(modifier.clip(u.round(round)),contentAlignment=Alignment.Center){
        if(loading)NexoSkeleton(u,Modifier.fillMaxSize(),round)
        if(model!=null)AsyncImage(model,null,Modifier.fillMaxSize(),contentScale=scale,onLoading={loading=true},onSuccess={loading=false},onError={loading=false})
    }
}
@Composable internal fun NexoScheduleSpinner(u:TvUnits,modifier:Modifier){
    val motion=rememberInfiniteTransition(label="scheduleSpinner")
    val rotation by motion.animateFloat(0f,360f,infiniteRepeatable(tween(950,easing=LinearEasing)),label="rotation")
    Canvas(modifier){val sw=u.space(3).toPx();drawCircle(Color.White.copy(alpha=.22f),radius=(size.minDimension-sw)/2,style=Stroke(sw));drawArc(Color.White,rotation,105f,false,topLeft=androidx.compose.ui.geometry.Offset(sw/2,sw/2),size=androidx.compose.ui.geometry.Size(size.width-sw,size.height-sw),style=Stroke(sw,cap=StrokeCap.Round))}
}
@Composable internal fun NexoScheduleLoading(u:TvUnits,modifier:Modifier){
    Row(modifier,horizontalArrangement=Arrangement.spacedBy(u.space(12))){
        Column(Modifier.width(u.space(120)),verticalArrangement=Arrangement.spacedBy(u.space(12))){repeat(8){NexoSkeleton(u,Modifier.fillMaxWidth().height(u.space(48)),10)}}
        repeat(7){d->Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(10))){repeat(4){r->NexoSkeleton(u,Modifier.fillMaxWidth().height(u.space(if((d+r)%2==0)115 else 85)),18)}}}
    }
}
