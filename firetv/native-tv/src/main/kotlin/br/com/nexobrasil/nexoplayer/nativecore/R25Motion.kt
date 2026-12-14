package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.platform.LocalDensity
import kotlinx.coroutines.delay

private data class R25MiniTrack(val title:String,val artist:String,val cover:String?)
@OptIn(ExperimentalFoundationApi::class)
@Composable internal fun R25MiniMetadata(u:TvUnits,title:String,artist:String,cover:String?,modifier:Modifier){
    val context=LocalContext.current
    val incoming=R25MiniTrack(title,artist,cover)
    var shown by remember{mutableStateOf(incoming)}
    LaunchedEffect(incoming){
        // Prepare new cover before moving the entire metadata group. No playback changes.
        if(incoming.cover!=null)try{kotlinx.coroutines.withTimeoutOrNull(1200L){coil.Coil.imageLoader(context).execute(coil.request.ImageRequest.Builder(context).data(incoming.cover).size(120).build())}}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){}
        shown=incoming
    }
    AnimatedContent(shown,modifier=modifier.clipToBounds(),transitionSpec={
        (slideInVertically(tween(340,easing=FastOutSlowInEasing)){it}+fadeIn(tween(340))) togetherWith
            (slideOutVertically(tween(300,easing=FastOutSlowInEasing)){-it}+fadeOut(tween(260)))
    },label="r25MiniTrack") { track ->
        Row(Modifier.fillMaxWidth().height(u.space(60)),verticalAlignment=Alignment.CenterVertically){
            Artwork(track.cover,Modifier.size(u.space(60)).clip(u.round(8)),scale=ContentScale.Crop)
            Spacer(Modifier.width(u.space(15)))
            Column(Modifier.weight(1f)){
                Copy(track.title.uppercase(),u,22,700,Modifier.basicMarquee(iterations=Int.MAX_VALUE,initialDelayMillis=2000,repeatDelayMillis=3000,velocity=24.dp),lines=1)
                Copy(track.artist,u,18,400,Modifier.basicMarquee(iterations=Int.MAX_VALUE,initialDelayMillis=2000,repeatDelayMillis=3000,velocity=24.dp),lines=1)
            }
        }
    }
}

@Composable internal fun R25RankMetadata(u:TvUnits,rank:Int,title:String,artist:String,accent:Color,focused:Boolean){
    val measurer=rememberTextMeasurer()
    val density=LocalDensity.current
    val titleStyle=u.referenceText(22,600).copy(lineHeight=u.text(22*1.16f))
    Row(Modifier.fillMaxWidth().height(u.space(77)),horizontalArrangement=Arrangement.spacedBy(u.space(5))){
        Copy("#$rank",u,19,800,color=accent)
        BoxWithConstraints(Modifier.weight(1f).fillMaxHeight().clipToBounds()){
            val widthPx=with(density){maxWidth.roundToPx()}.coerceAtLeast(1)
            val long=remember(title,titleStyle,widthPx,measurer){measurer.measure(AnnotatedString(title),style=titleStyle,maxLines=2,constraints=Constraints(maxWidth=widthPx)).let{it.lineCount>1||it.hasVisualOverflow}}
            var artistShown by remember(title,artist,focused,long){mutableStateOf(false)}
            LaunchedEffect(title,artist,focused,long){if(focused&&long&&artist.isNotBlank())while(true){delay(4000L);artistShown=!artistShown}}
            if(long){
                AnimatedContent(artistShown,transitionSpec={
                    (slideInVertically(tween(330)){it}+fadeIn(tween(300))) togetherWith (slideOutVertically(tween(300)){-it}+fadeOut(tween(250)))
                },label="r25RankMetadata"){showArtist->Copy(if(showArtist)artist else title,u,if(showArtist)19 else 22,if(showArtist)400 else 600,Modifier.fillMaxWidth(),lines=2)}
            }else Column(verticalArrangement=Arrangement.spacedBy(u.space(1))){Copy(title,u,22,600,lines=1);Copy(artist,u,18,400,lines=2)}
        }
    }
}

@Composable internal fun R25Digits(u:TvUnits,value:String,font:Int,numeric:Long?,clock:Boolean=false){
    var previous by remember{mutableStateOf(numeric)}
    var upward by remember{mutableStateOf(true)}
    var displayed by remember{mutableStateOf(value)}
    var delays by remember{mutableStateOf(emptyMap<Int,Int>())}
    LaunchedEffect(value,numeric){
        val old=previous
        upward=R25Rules.upward(old,numeric,clock)
        previous=numeric
        delays=R25Rules.changedDigitDelays(displayed,value)
        // Separate from animation state; unchanged characters never get a delayed transition.
        displayed=value
    }
    Row(verticalAlignment=Alignment.CenterVertically){
        displayed.forEachIndexed{index,c->
            key(index){
                if(c.isDigit()){
                    val wait=delays[index]?:0
                    AnimatedContent(c,modifier=Modifier.width(u.space(font*.67f)).height(u.space(font*1.22f)).clipToBounds(),transitionSpec={
                        val sign=if(upward)1 else -1
                        (slideInVertically(tween(300,delayMillis=wait,easing=FastOutSlowInEasing)){it*sign}+fadeIn(tween(200,delayMillis=wait))) togetherWith
                        (slideOutVertically(tween(300,delayMillis=wait,easing=FastOutSlowInEasing)){-it*sign}+fadeOut(tween(200,delayMillis=wait)))
                    },contentAlignment=Alignment.Center,label="r25Digit$index"){digit->Copy(digit.toString(),u,font,400)}
                }else Copy(c.toString(),u,font,400)
            }
        }
    }
}
