package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.runtime.*
import androidx.compose.animation.togetherWith
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.Alignment
import androidx.compose.ui.geometry.Offset
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.*
import org.json.JSONObject

internal val LocalNexoRewards=compositionLocalOf<NativeRewardState?>{null}
internal fun nativePointsLabel(value:Double)=if(value%1.0==0.0)value.toLong().toString()else String.format(java.util.Locale("pt","BR"),"%.1f",value)
internal class NativeRewardState(private val services:NativeServices,private val owner:String,private val profile:String){
    var total by mutableStateOf<Double?>(null);private set
    var initialLoading by mutableStateOf(true);private set
    val v31Likes=mutableStateMapOf<String,Boolean>()
    val v31Pending=mutableStateMapOf<String,Boolean>()
    var v31Scope:kotlinx.coroutines.CoroutineScope?=null
    fun v31Rollback(previous:Double?){if(previous!=null)total=previous}
    fun v31Preview(delta:Double,x:Float,y:Float){val before=total?:return;total=(before+delta).coerceAtLeast(0.0);gained=total!!-before;source=Offset(x,y);serial++}
    var serial by mutableIntStateOf(0);private set
    var source by mutableStateOf(Offset(1580f,490f));private set
    var gained by mutableDoubleStateOf(0.0);private set
    private val historyItems=linkedSetOf<String>()
    private var historyBusy=false
    suspend fun visitHistory(item:JSONObject){
        val id=listOf(item.str("dia"),item.str("horario"),item.str("musica"),item.str("artista")).joinToString("|")
        if(item.str("musica").isBlank())return
        historyItems.add(id)
        if(historyItems.size<8||historyBusy)return
        historyBusy=true
        val batch=historyItems.take(8)
        try{val before=total?:read();services.historyReward(owner,batch,profile);historyItems.removeAll(batch.toSet());val after=read();if(before!=null&&after!=null&&after>before){gained=after-before;source=Offset(1580f,490f);serial++}}catch(e:CancellationException){throw e}catch(_:Exception){}finally{historyBusy=false}
    }
    suspend fun read():Double?{
        return try{services.pointsTotal(owner,profile).also{total=it}}catch(e:CancellationException){throw e}catch(_:Exception){null}finally{initialLoading=false}
    }
    suspend fun confirm(before:Double?,x:Float,y:Float){
        val after=read()
        if(before!=null&&after!=null&&after!=before){gained=after-before;source=Offset(x,y);serial++}
    }
}
@Composable internal fun NativeRewardOverlay(u:TvUnits,state:NativeRewardState?,screen:Screen,accent:Color){
    if(state==null)return
    val context=androidx.compose.ui.platform.LocalContext.current
    val serial=state.serial
    var badge by remember(state){mutableStateOf(false)}
    var revealTotal by remember(state){mutableStateOf(false)}
    var earned by remember(state){mutableDoubleStateOf(0.0)}
    var previous by remember(state){mutableDoubleStateOf(0.0)}
    var finalTotal by remember(state){mutableDoubleStateOf(0.0)}
    val count=remember(state){Animatable(0f)}
    val flight=remember(state){Animatable(0f)}
    var flying by remember(state){mutableStateOf(false)}
    LaunchedEffect(state,serial){
        if(serial==0)return@LaunchedEffect
        val total=state.total?:return@LaunchedEffect
        earned=state.gained;previous=(total-earned).coerceAtLeast(0.0);finalTotal=total
        count.snapTo(0f);revealTotal=false;badge=true
        flight.snapTo(0f);flying=earned!=0.0&&screen!=Screen.PROFILE;badge=false
        if(earned>0)launch{launchChime(context)}
        if(flying){flight.animateTo(1f,tween(800,easing=FastOutSlowInEasing));flying=false;badge=true}else {badge=true;delay(850)}
        revealTotal=true
        delay(280L)
        count.animateTo(1f,tween(1100,easing=FastOutSlowInEasing))
        delay(2050);badge=false
    }
    if(flying&&earned!=0.0){
        val profilePoint=Offset(if(screen==Screen.HOME)148f else 1791f,if(screen==Screen.HOME)635f else 107f)
        val start=if(earned>0.0)state.source else profilePoint;val target=if(earned>0.0)profilePoint else state.source
        val p=flight.value;val x=start.x+(target.x-start.x)*p;val y=start.y+(target.y-start.y)*p-120f*sin(PI.toFloat()*p)
        NativeV22Coin(u,u.at(x-27f,y-27f,54,54).graphicsLayer{alpha=if(p>.86f)((1f-p)/.14f).coerceIn(0f,1f)else 1f;rotationY=360f*p})
    }
    if(screen!=Screen.PROFILE){
        Box(if(screen==Screen.HOME)u.at(96,700,500,72)else u.at(1320,155,508,72),contentAlignment=if(screen==Screen.HOME)Alignment.CenterStart else Alignment.CenterEnd){
            androidx.compose.animation.AnimatedVisibility(visible=badge,enter=androidx.compose.animation.slideInVertically(tween(320,easing=FastOutSlowInEasing)){-it/2}+androidx.compose.animation.fadeIn(tween(320)),exit=androidx.compose.animation.slideOutVertically(tween(300)){-it/2}+androidx.compose.animation.fadeOut(tween(300))){
                Row(Modifier.height(u.space(62)).background(accent,u.round(31)).padding(start=u.space(17),end=u.space(if(revealTotal)6 else 17)),horizontalArrangement=Arrangement.spacedBy(u.space(9)),verticalAlignment=Alignment.CenterVertically){
                    NativeV22Coin(u,Modifier.size(u.space(48)))
                    Copy((if(earned>0)"+" else "−")+nativePointsLabel(kotlin.math.abs(earned)),u,26,700)
                    androidx.compose.animation.AnimatedVisibility(revealTotal,enter=androidx.compose.animation.expandHorizontally(tween(320,easing=FastOutSlowInEasing),expandFrom=Alignment.End)+androidx.compose.animation.fadeIn(tween(250)),exit=androidx.compose.animation.shrinkHorizontally(tween(200),shrinkTowards=Alignment.End)+androidx.compose.animation.fadeOut(tween(180))){
                        val current=previous+(finalTotal-previous)*count.value
                        val displayed=if(count.value>=1f)finalTotal else if(previous%1.0==0.0&&finalTotal%1.0==0.0){if(earned<0)kotlin.math.ceil(current)else kotlin.math.floor(current)}else current
                        Box(Modifier.background(Color.Black.copy(alpha=.28f),u.round(27)).padding(horizontal=u.space(18),vertical=u.space(8)),contentAlignment=Alignment.Center){
                            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(7))){if(NexoTvParity.enabled)PositivaRollingPoints(u,nativePointsLabel(if(count.value>0f)finalTotal else previous),earned>=0.0)else Copy(nativePointsLabel(displayed),u,30,650);Copy("pts",u,18,400)}
                        }
                    }
                }
            }
        }
    }
}

@Composable internal fun NativeV22Coin(u:TvUnits,modifier:Modifier){
    androidx.compose.foundation.Image(androidx.compose.ui.res.painterResource(R.drawable.nexo_v22_coin),contentDescription=null,modifier=modifier,contentScale=androidx.compose.ui.layout.ContentScale.Fit)
}
private suspend fun launchChime(context:android.content.Context)=withContext(Dispatchers.IO){
    var player:android.media.MediaPlayer?=null
    try{
        val attrs=android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_GAME).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        val p=android.media.MediaPlayer.create(context,R.raw.nexo_v22_coins,attrs,0)?:return@withContext
        player=p;p.setVolume(.40f,.40f);p.start();delay((p.duration.toLong()+100L).coerceIn(150L,4000L))
    }catch(e:CancellationException){throw e}catch(_:Exception){}finally{player?.release()}
}

@Composable internal fun NativeRewardHost(services:NativeServices,owner:String?,account:JSONObject?,screen:Screen,profile:String="",operationScope:kotlinx.coroutines.CoroutineScope?=null,content:@Composable ()->Unit){
    val user=account.str("id")
    val state=remember(owner,user,profile){if(owner.isNullOrBlank()||user.isBlank())null else NativeRewardState(services,owner,profile)}
    val v31HostScope=rememberCoroutineScope()
    SideEffect{state?.v31Scope=operationScope?:v31HostScope}
    LaunchedEffect(state,screen==Screen.PROFILE){if(state?.v31Pending?.isEmpty()==true)state?.read()}
    CompositionLocalProvider(LocalNexoRewards provides state,content=content)
}

// NEXO_PROFILE_SKELETON_V2

// NEXO_V5_VISUAL

// NEXO_V7_FOUR

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V14_20261202

// NEXO_LOCAL_V20_20261202

// NEXO_LOCAL_V22_20261202

// NEXO_LOCAL_V31_20261203

@Composable private fun PositivaRollingPoints(u:TvUnits,label:String,increasing:Boolean){
    Row(Modifier.clipToBounds(),verticalAlignment=Alignment.CenterVertically){
        label.reversed().mapIndexed{index,char->index to char}.reversed().forEach{(index,char)->key(index){
            androidx.compose.animation.AnimatedContent(targetState=char,transitionSpec={
                (androidx.compose.animation.slideInVertically(tween(350)){if(increasing)it else -it} togetherWith androidx.compose.animation.slideOutVertically(tween(350)){if(increasing)-it else it})
            },label="pointsDigit"){digit->Copy(digit.toString(),u,30,650)}
        }}
    }
}

// NEXO_POSITIVA_RODADA_10B
