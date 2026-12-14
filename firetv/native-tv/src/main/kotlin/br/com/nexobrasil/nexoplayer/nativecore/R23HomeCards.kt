@file:OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class, androidx.compose.foundation.ExperimentalFoundationApi::class)

package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Canvas
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Offset
import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.zIndex
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

internal data class R23ArtistPhoto(val bitmap:android.graphics.Bitmap,val credit:String)
internal suspend fun r23LoadArtistPhoto(context:android.content.Context,owner:String,user:String,artist:String,approved:List<NexoBackgroundImage>,top:Boolean):R23ArtistPhoto? {
    return R29TopBackgrounds.load(context,owner,user,artist,approved,top)?.let{R23ArtistPhoto(it.bitmap,it.source.credit)}
}

@Composable internal fun R23HomeCards(u:TvUnits,program:JSONObject?,presenter:JSONObject?,stationName:String,accent:Color,owner:String?,account:JSONObject?,profile:String,services:NativeServices,approved:Map<String,NexoBackgroundSpec>,firstFocus:FocusRequester,railFocus:FocusRequester,headerFocus:FocusRequester,bottomFocus:FocusRequester,enabled:Boolean,onAudio:()->Unit,onCatalog:()->Unit,onEpisode:(JSONObject)->Unit,modifier:Modifier=Modifier){
    val context=LocalContext.current
    val user=account.str("id")
    val revision=NexoV23Top10.revision
    val playlist=remember(owner,user,profile,revision){if(owner.isNullOrBlank()||user.isBlank()||profile.isNotBlank())emptyList() else NexoV23Top10.read(context,owner,user)}
    val first=playlist.firstOrNull()
    val artist=first.str("artista")
    val title=first.str("titulo").ifBlank{first.str("musica")}.ifBlank{first.str("title")}
    val approvedPhotos=approved[nexoBackgroundKey(artist)]?.images.orEmpty()
    var photo by remember(owner,user,artist){mutableStateOf<R23ArtistPhoto?>(null)}
    LaunchedEffect(owner,user,artist,approvedPhotos){if(!owner.isNullOrBlank()&&user.isNotBlank()&&artist.isNotBlank()){
        while(photo==null){photo=r23LoadArtistPhoto(context,owner,user,artist,approvedPhotos,false);if(photo==null)kotlinx.coroutines.delay(60_000L)}
    }}
    val secondFocus=remember{FocusRequester()}
    var selected by remember{mutableIntStateOf(0)}
    var focusedCard by remember{mutableIntStateOf(-1)}
    var hoveredCard by remember{mutableIntStateOf(-1)}
    var manualSerial by remember{mutableIntStateOf(0)}
    val bannerIds=remember{listOf("no_ar","top10")}
    val bannerCount=bannerIds.size
    val progress=remember{Animatable(0f)}
    val paused=focusedCard>=0||hoveredCard>=0||!enabled
    LaunchedEffect(selected,paused,manualSerial,bannerCount){
        if(!paused&&bannerCount>1){
            progress.snapTo(0f)
            progress.animateTo(1f,tween(R27Rules.BANNER_MS,easing=LinearEasing))
            selected=R27Rules.nextBanner(selected,bannerCount)
        }
    }
    val shift=animateFloatAsState(R23Rules.homeShift(selected),tween(440,easing=FastOutSlowInEasing),label="r23HomeSlide")
    val scope=rememberCoroutineScope()
    var pending by remember{mutableStateOf(false)}
    var status by remember(artist,title){mutableStateOf("")}
    Box(modifier.fillMaxSize().clipToBounds()){
        R23HomeCard(u,0,selected,shift,firstFocus,railFocus,secondFocus,headerFocus,bottomFocus,enabled,{selected=0;manualSerial++},{has->if(has)focusedCard=0 else if(focusedCard==0)focusedCard=-1},{has->if(has)hoveredCard=0 else if(hoveredCard==0)hoveredCard=-1},onAudio){
            Box(Modifier.fillMaxSize().background(Brush.linearGradient(0f to androidx.compose.ui.graphics.lerp(accent,Color.Black,.12f),.52f to androidx.compose.ui.graphics.lerp(accent,Color.Black,.40f),.88f to Color(0xFF090909),1f to Color(0xFF050505),start=androidx.compose.ui.geometry.Offset.Zero,end=androidx.compose.ui.geometry.Offset.Infinite)))
            val portrait=safeImage(presenter.str("foto"))
            if(portrait!=null)Artwork(portrait,Modifier.align(Alignment.BottomEnd).fillMaxHeight().width(u.space(570)),scale=ContentScale.Fit)
            Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Color.Black.copy(alpha=.18f),.45f to Color.Black.copy(alpha=.16f),.75f to Color.Transparent)))
            Column(Modifier.align(Alignment.TopStart).padding(u.space(44)).width(u.space(590)),verticalArrangement=Arrangement.spacedBy(u.space(14))){HomeProgramInfo(u,program,presenter,stationName,accent)}
        }
        R23HomeCard(u,1,selected,shift,secondFocus,firstFocus,FocusRequester.Cancel,headerFocus,bottomFocus,enabled,{selected=1;manualSerial++},{has->if(has)focusedCard=1 else if(focusedCard==1)focusedCard=-1},{has->if(has)hoveredCard=1 else if(hoveredCard==1)hoveredCard=-1},{
            if(!pending){
                if(first==null){onCatalog()}else{
                    pending=true;status=""
                    scope.launch{
                        try{
                            val video=if(NexoV23Top10.playable(first))first.str("videoId") else withTimeoutOrNull(9500L){services.v30FindAlternateClip(artist,title,emptySet())}
                            if(video.isNullOrBlank()){status="Clipe indisponível. Tente novamente.";return@launch}
                            val chosen=JSONObject(first.toString()).put("videoId",video).put("title",title).put("catalog","Seu Top10")
                            val queue=(listOf(chosen)+playlist.drop(1)).filter{NexoV23Top10.playable(it)}.map{row->JSONObject(row.toString()).put("title",row.str("titulo").ifBlank{row.str("musica")}.ifBlank{row.str("title")}).put("catalog","Seu Top10")}
                            onEpisode(chosen.put("v28Playlist",org.json.JSONArray(queue)).put("v23Playlist",org.json.JSONArray(queue)))
                        }catch(e:CancellationException){throw e}catch(_:Exception){status="Não foi possível abrir o clipe."}finally{pending=false}
                    }
                }
            }
        }){
            Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(accent.copy(alpha=.62f),Color(0xFF29292D),Color(0xFF101014)))))
            Crossfade(photo,modifier=Modifier.fillMaxSize(),animationSpec=tween(500),label="r23HomeTopPhoto"){p->if(p!=null)androidx.compose.foundation.Image(remember(p){p.bitmap.asImageBitmap()},null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)}
            Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to accent.copy(alpha=.57f),.34f to accent.copy(alpha=.19f),.65f to Color.Transparent,1f to Color.Transparent)))
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent,Color.Transparent,Color.Black.copy(alpha=.54f)))))
            NexoPositivaTopSeal(u,accent,Modifier.align(Alignment.TopStart).padding(u.space(44)))
            Column(Modifier.align(Alignment.BottomStart).padding(u.space(44)).width(u.space(830)),verticalArrangement=Arrangement.spacedBy(u.space(8))){
                if(first!=null)Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(20))){
                    Artwork(safeImage(first.str("capa")),Modifier.size(u.space(116)).clip(u.round(12)),scale=ContentScale.Crop)
                    Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(3))){
                        Box(Modifier.size(u.space(43)).background(accent,u.round(12)),contentAlignment=Alignment.Center){Copy("#1",u,21,700,color=r28BadgeInk())}
                        Copy(title,u,31,700,lines=2);Copy(artist,u,23,400,lines=2)
                    }
                }else Copy("Sua playlist de músicas",u,29,600,lines=2)
                if(pending||status.isNotBlank())Copy(if(pending)"Buscando clipe…" else status,u,18,400,lines=2)
                val credit=R27Rules.visibleCredit(photo?.credit.orEmpty());if(credit.isNotBlank())Copy(credit,u,13,400,lines=2,color=Color.White.copy(alpha=.82f))
            }
        }
        // Draw-only progress update: no per-frame recomposition of the artwork or carrousel.
        Canvas(u.at(265,775,bannerCount*74,12)){
            val w=u.space(64).toPx();val gap=u.space(10).toPx();val ht=u.space(6).toPx()
            repeat(bannerCount){index->
                val x=index*(w+gap);val r=CornerRadius(ht/2)
                drawRoundRect(Color.White.copy(alpha=.23f),Offset(x,0f),Size(w,ht),r)
                val fill=R27Rules.barFill(index,selected,progress.value)
                if(fill>0f)drawRoundRect(Color.White,Offset(x,0f),Size(w*fill,ht),CornerRadius(minOf(ht/2,w*fill/2)))
            }
        }
    }
}

@Composable private fun R23HomeCard(u:TvUnits,index:Int,selected:Int,shift:State<Float>,focus:FocusRequester,leftTarget:FocusRequester,rightTarget:FocusRequester,upTarget:FocusRequester,downTarget:FocusRequester,enabled:Boolean,onFocus:()->Unit,onFocusPresence:(Boolean)->Unit,onHoverPresence:(Boolean)->Unit,onClick:()->Unit,content:@Composable BoxScope.()->Unit){
    var focused by remember{mutableStateOf(false)}
    val interaction=remember{MutableInteractionSource()}
    val hovered by interaction.collectIsHoveredAsState()
    val highlighted=enabled&&(focused||hovered)
    val scale=animateFloatAsState(if(highlighted)1.045f else 1f,tween(280,easing=FastOutSlowInEasing),label="r23CardScale")
    val alpha=animateFloatAsState(R23Rules.cardOpacity(index,selected),tween(350),label="r23CardOpacity")
    LaunchedEffect(hovered,enabled){onHoverPresence(hovered&&enabled);if(hovered&&enabled)onFocus()}
    Box(u.at(265+index*R23Rules.cardPitch,260,1140,480).zIndex(if(highlighted)1f else 0f).graphicsLayer{translationX=-u.space(shift.value).toPx();scaleX=scale.value;scaleY=scale.value;this.alpha=alpha.value}
        .focusRequester(focus).focusProperties{left=leftTarget;right=rightTarget;canFocus=enabled}
        .onFocusChanged{focused=it.isFocused;onFocusPresence(it.isFocused);if(it.isFocused)onFocus()}.hoverable(interaction,enabled=enabled).clip(u.round(32)).clickable(interactionSource=interaction,indication=null,enabled=enabled,onClick=onClick),content=content)
}
