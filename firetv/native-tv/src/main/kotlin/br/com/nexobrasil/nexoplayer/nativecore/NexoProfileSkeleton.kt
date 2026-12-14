package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.runtime.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage

@Composable internal fun NexoSkeleton(u:TvUnits,modifier:Modifier,round:Int=12){
    val motion=rememberInfiniteTransition(label="profileSkeleton")
    val alpha by motion.animateFloat(initialValue=.10f,targetValue=.23f,animationSpec=infiniteRepeatable(tween(850),RepeatMode.Reverse),label="pulse")
    Box(modifier.background(Color.White.copy(alpha=alpha),u.round(round)))
}
@Composable internal fun NexoProfileRowSkeleton(u:TvUnits,y:Int,authenticated:Boolean,second:Boolean=false){
    Row(u.at(180,y,1250,160),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(24))){
        NexoSkeleton(u,Modifier.size(u.space(150)),100)
        Column(verticalArrangement=Arrangement.spacedBy(u.space(12))){
            NexoSkeleton(u,Modifier.size(u.space(if(second)260 else 220),u.space(29)))
            if(!second)Row(horizontalArrangement=Arrangement.spacedBy(u.space(12))){
                NexoSkeleton(u,Modifier.size(u.space(140),u.space(40)),24)
                NexoSkeleton(u,Modifier.size(u.space(220),u.space(44)),24)
                if(authenticated)NexoSkeleton(u,Modifier.size(u.space(240),u.space(44)),24)
            }
        }
    }
}
@Composable internal fun NexoProfileSkeleton(u:TvUnits,authenticated:Boolean){
    NexoSkeleton(u,u.at(100,64,100,90),18)
    NexoSkeleton(u,u.at(220,94,if(authenticated)600 else 860,34))
    NexoProfileRowSkeleton(u,275,authenticated)
    NexoProfileRowSkeleton(u,465,authenticated,!authenticated)
    if(authenticated)NexoProfileRowSkeleton(u,650,false,true)
}
@Composable internal fun NexoMyStationSkeleton(u:TvUnits,main:Boolean){
    Column(u.at(180,195,1560,800).padding(u.space(10)),verticalArrangement=Arrangement.spacedBy(u.space(24))){
        Row(Modifier.padding(u.space(8)),horizontalArrangement=Arrangement.spacedBy(u.space(18))){listOf(145,104,125,230).forEach{width->NexoSkeleton(u,Modifier.size(u.space(width),u.space(58)),30)}}
        Row(horizontalArrangement=Arrangement.spacedBy(u.space(36)),verticalAlignment=Alignment.CenterVertically){NexoSkeleton(u,Modifier.size(u.space(185)),100);Column(verticalArrangement=Arrangement.spacedBy(u.space(12))){NexoSkeleton(u,Modifier.size(u.space(240),u.space(38)));NexoSkeleton(u,Modifier.size(u.space(145),u.space(26)));NexoSkeleton(u,Modifier.size(u.space(270),u.space(44)),24)}}
        NexoSkeleton(u,Modifier.size(u.space(270),u.space(30)))
        repeat(if(main)4 else 1){r->Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(u.space(24))){repeat(if(main&&r<3)3 else 1){NexoSkeleton(u,Modifier.weight(1f).height(u.space(83)),14)}}}
    }
}
@Composable internal fun NexoLikesSkeleton(u:TvUnits){
    Column(verticalArrangement=Arrangement.spacedBy(u.space(22))){repeat(2){Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(u.space(22))){repeat(5){Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(10))){NexoSkeleton(u,Modifier.fillMaxWidth().aspectRatio(1f),16);NexoSkeleton(u,Modifier.fillMaxWidth().height(u.space(55)),14)}}}}}
}
@Composable internal fun NexoFriendsSkeleton(u:TvUnits){
    Column(verticalArrangement=Arrangement.spacedBy(u.space(14))){repeat(4){Row(Modifier.fillMaxWidth().padding(u.space(14)),horizontalArrangement=Arrangement.spacedBy(u.space(16)),verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(8))){NexoSkeleton(u,Modifier.width(u.space(230)).height(u.space(26)));NexoSkeleton(u,Modifier.width(u.space(160)).height(u.space(20)))};repeat(2){NexoSkeleton(u,Modifier.size(u.space(160),u.space(46)),24)}}}}
}
@Composable internal fun NexoLoadingCover(u:TvUnits,url:Any?){
    var loaded by remember(url){mutableStateOf(false)}
    Box(Modifier.fillMaxSize()){
        if(!loaded)NexoSkeleton(u,Modifier.fillMaxSize(),16)
        AsyncImage(url,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop,onSuccess={loaded=true},onError={loaded=true})
    }
}
