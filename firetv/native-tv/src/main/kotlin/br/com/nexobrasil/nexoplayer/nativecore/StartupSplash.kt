package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.tv.material3.Text
import kotlinx.coroutines.delay

/** Geometry from Lote 16 SplashScreen.tsx; no remote image is required to show it. */
@Composable internal fun StartupSplash(stage: String) {
    var dot by remember { mutableIntStateOf(0) }

    LaunchedEffect(Unit) { while(true){ delay(500L); dot=(dot+1)%3 } }

    val logo=if(BuildConfig.STATION_SLUG=="positivafm") R.drawable.splash_positiva else R.drawable.splash_interativa
    TvViewport(Modifier.background(Color.Black)) { u ->
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            Image(painterResource(logo),contentDescription="Logo da emissora",
                modifier=Modifier.align(Alignment.Center).size(u.space(384),u.space(356.4)),
                contentScale=ContentScale.Fit)
            Column(Modifier.align(Alignment.BottomCenter).padding(bottom=u.space(84)).fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(8))) {
                Row(horizontalArrangement=Arrangement.Center,verticalAlignment=Alignment.CenterVertically) {
                    Text("Carregando sua experiência ",color=Color.White,style=u.referenceText(29.76,400))
                    repeat(3) { index ->
                        val a by animateFloatAsState(if(index==dot) 1f else .2f,tween(230),label="dot")
                        Text(".",modifier=Modifier.alpha(a),color=Color.White,style=u.referenceText(29.76,400))
                    }
                }
                Box(Modifier.fillMaxWidth().height(u.space(27)).clipToBounds().semantics { liveRegion=LiveRegionMode.Polite },contentAlignment=Alignment.Center){
                    AnimatedContent(targetState=stage,modifier=Modifier.fillMaxSize(),contentAlignment=Alignment.Center,transitionSpec={
                        ((slideInVertically(tween(500,easing=FastOutSlowInEasing)){it}+fadeIn(tween(380))) togetherWith
                            (slideOutVertically(tween(500,easing=FastOutSlowInEasing)){-it}+fadeOut(tween(380)))).using(SizeTransform(clip=true))
                    },label="splashStatus"){status->
                        Text(status,color=Color.White.copy(alpha=.60f),style=u.referenceText(18,400),textAlign=TextAlign.Center,maxLines=1)
                    }
                }
                Text("V - "+BuildConfig.VERSION_NAME.substringBefore("-"),color=Color.White.copy(alpha=.50f),style=u.referenceText(15,400),textAlign=TextAlign.Center,maxLines=1)
            }
        }
    }
}


// NEXO_SPLASH_HOME_V1

// NEXO_HOME_SCHEDULE_V2

// NEXO_COMPACT_V2

// NEXO_LOCAL_V11_20261202
