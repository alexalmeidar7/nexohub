package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import coil.compose.AsyncImage
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

internal val LocalNativeAdMetric=staticCompositionLocalOf<(String,String,String)->Unit>{{_,_,_->}}

internal fun nativeVisualAd(rows:List<JSONObject>,placement:String,day:String,program:String,now:Long):JSONObject?{
    val eligible=rows.filter{it.str("start_date")<=day&&day<=it.str("end_date")&&
        (it.strings("program_ids").isEmpty()||program in it.strings("program_ids"))}
        .sortedBy{it.str("id")}
        .mapNotNull{campaign->campaign.rows("media").firstOrNull{it.str("placement")==placement&&safeImage(it.str("url"))!=null}}
    return eligible.takeIf{it.isNotEmpty()}?.let{it[((now/300000L)%it.size).toInt()]}
}

@Composable internal fun rememberNativeVisualAd(
    rows:List<JSONObject>,day:String,program:String,channel:String,enabled:Boolean,
):JSONObject?{
    val context=LocalContext.current
    val inventory by rememberUpdatedState(rows)
    var ad by remember(channel,program,day,enabled){mutableStateOf<JSONObject?>(null)}
    var next by remember(channel){mutableIntStateOf(0)}
    LaunchedEffect(channel,program,day,enabled){
        if(!enabled)return@LaunchedEffect
        val placements=listOf("cover_ads" to 20000L,"naming_rights" to 15000L)
        while(true){
            delay(120000L)
            for(i in placements.indices){
                val (placement,duration)=placements[next++%placements.size]
                val creative=nativeVisualAd(inventory,placement,day,program,System.currentTimeMillis())?:continue
                val url=creative.str("url")
                val ready=withTimeoutOrNull(6000L){
                    context.imageLoader.execute(ImageRequest.Builder(context).data(url).size(440,440).build()) is SuccessResult
                }==true
                if(ready){ad=creative;delay(duration);ad=null}
                break
            }
        }
    }
    return ad
}

@Composable internal fun NativePlacedAd(u:TvUnits,media:JSONObject,modifier:Modifier,interactive:Boolean=true){
    val url=safeImage(media.str("url"))?:return
    val placement=media.str("placement")
    val campaign=media.str("localCampaignId")
    val report=LocalNativeAdMetric.current
    val link=safeImage(media.str("link")).takeIf{interactive&&media.optBoolean("clickable")}
    var loaded by remember(url,campaign){mutableStateOf(false)}
    var open by remember(url,campaign){mutableStateOf(false)}
    var focused by remember(url,campaign){mutableStateOf(false)}
    BackHandler(open){open=false}
    val action=if(link!=null&&loaded)Modifier.onFocusChanged{focused=it.isFocused}
        .border(u.space(if(focused)3 else 0),Color.White,u.round(12))
        .clickable{open=!open;if(open&&campaign.isNotBlank())report(placement,campaign,"qr_open")}
        else Modifier
    Box(modifier.then(action),contentAlignment=Alignment.Center){
        AsyncImage(url,"Publicidade",Modifier.fillMaxSize(),contentScale=ContentScale.Fit,onSuccess={
            loaded=true
            if(campaign.isNotBlank())report(placement,campaign,"impression")
        })
        if(open&&link!=null)Box(Modifier.fillMaxSize().background(Color.Black),contentAlignment=Alignment.Center){
            NativeQr(link,Modifier.size(u.space(142)),compact=true)
        }
    }
}
