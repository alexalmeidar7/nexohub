package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.runtime.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.zIndex
import androidx.media3.common.Player
import kotlinx.coroutines.delay

// Keep the live picture and chrome intact during rebuffering. Only this small overlay animates.
@Composable internal fun NexoV9StreamingIndicator(u:TvUnits,requested:Boolean,modifier:Modifier=Modifier){
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(requested){
        if(requested){delay(600);visible=true}else{delay(250);visible=false}
    }
    if(visible) Box(modifier.size(u.space(54)).background(Color(0xB51B1B1F),CircleShape),contentAlignment=Alignment.Center){
        NativeSpinner(u,Modifier.size(u.space(31)))
    }
}

@Composable internal fun NexoV9PlayerWaiting(p:Player?):Boolean {
    fun waiting():Boolean = p!=null && p.playWhenReady && (p.playbackState==Player.STATE_BUFFERING||p.playbackState==Player.STATE_IDLE||p.playbackState==Player.STATE_ENDED||p.playerError!=null)
    var value by remember(p){mutableStateOf(waiting())}
    DisposableEffect(p){
        if(p==null)onDispose{} else {
            val listener=object:Player.Listener{override fun onEvents(player:Player,events:Player.Events){value=waiting()}}
            p.addListener(listener);value=waiting();onDispose{p.removeListener(listener)}
        }
    }
    return value
}

// NEXO_V9_STABILITY
