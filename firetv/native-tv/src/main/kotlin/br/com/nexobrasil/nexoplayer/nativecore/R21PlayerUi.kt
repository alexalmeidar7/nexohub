package br.com.nexobrasil.nexoplayer.nativecore

import android.view.KeyEvent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.delay
import org.json.JSONObject

internal fun r21ActivationKey(code:Int)=code==KeyEvent.KEYCODE_DPAD_CENTER||code==KeyEvent.KEYCODE_ENTER||code==KeyEvent.KEYCODE_NUMPAD_ENTER||code==KeyEvent.KEYCODE_BUTTON_A

// Key only on entry/channel identity, never on controls, input, playback or metadata.
@Composable internal fun rememberR21VideoTrackWindow(video:Boolean,channel:String?):State<Boolean>{
    val visible=remember(video,channel){mutableStateOf(false)}
    LaunchedEffect(video,channel){
        if(video&&channel!=null){delay(R21_TRACK_DELAY);visible.value=true;delay(R21_TRACK_DURATION);visible.value=false}
    }
    return visible
}

@Composable internal fun R21VideoTrackOverlay(u:TvUnits,visible:Boolean,controls:Boolean,services:NativeServices,account:JSONObject?,owner:String,title:String,artist:String,cover:String,accent:Color,like:FocusRequester,transport:FocusRequester,clock:FocusRequester){
    var hadFocus by remember{mutableStateOf(false)}
    LaunchedEffect(visible){if(!visible&&hadFocus&&controls){withFrameNanos{};runCatching{transport.requestFocus()}};if(!visible)hadFocus=false}
    AnimatedVisibility(visible=visible,modifier=u.at(134,455,850,165),enter=fadeIn(tween(200))+slideInHorizontally(tween(220)){-it/12},exit=fadeOut(tween(200))+slideOutHorizontally(tween(220)){-it/12}){
        Box(Modifier.fillMaxSize()){
            NativeLike(u,services,account,owner,title,artist,cover,Modifier.fillMaxSize(),Modifier.focusRequester(like).onFocusChanged{if(it.isFocused)hadFocus=true else if(visible)hadFocus=false}.focusProperties{down=transport;right=clock},videoStyle=true,enabled=controls&&visible,accent=accent)
        }
    }
}
