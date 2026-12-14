package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.unit.IntSize

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.focusable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.draw.clip
import androidx.compose.animation.Crossfade
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.core.tween
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import java.util.UUID
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter

private val nativeQrCache=android.util.LruCache<String,android.graphics.Bitmap>(20)
internal fun nativeQrBitmap(value:String,compact:Boolean):android.graphics.Bitmap{
    val key=(if(compact)"compact:" else "full:")+value
    nativeQrCache.get(key)?.let{return it}
    val matrix=if(compact)QRCodeWriter().encode(value,BarcodeFormat.QR_CODE,1,1,mapOf(com.google.zxing.EncodeHintType.MARGIN to 4,com.google.zxing.EncodeHintType.ERROR_CORRECTION to com.google.zxing.qrcode.decoder.ErrorCorrectionLevel.M))else QRCodeWriter().encode(value,BarcodeFormat.QR_CODE,256,256)
    val pixels=IntArray(matrix.width*matrix.height){i->if(matrix[i%matrix.width,i/matrix.width])android.graphics.Color.BLACK else android.graphics.Color.WHITE}
    return android.graphics.Bitmap.createBitmap(pixels,matrix.width,matrix.height,android.graphics.Bitmap.Config.ARGB_8888).also{nativeQrCache.put(key,it)}
}
@Composable internal fun NativeQr(value:String,modifier:Modifier,compact:Boolean=false){
    val bitmap=remember(value,compact){nativeQrBitmap(value,compact).asImageBitmap()}
    Canvas(modifier.background(Color.White)){
        val edge=minOf(size.width,size.height).toInt().coerceAtLeast(1)
        drawImage(bitmap,dstSize=IntSize(edge,edge),filterQuality=FilterQuality.None)
    }
}
@Composable internal fun NativePairPanel(u:TvUnits,services:NativeServices,onClose:()->Unit,onAccount:(JSONObject)->Unit,accent:Color){
    var attempt by remember{mutableIntStateOf(0)}
    var pair by remember{mutableStateOf<NativeServices.Pair?>(null)}
    var message by remember{mutableStateOf("Gerando código seguro...")}
    var loading by remember{mutableStateOf(true)}
    var deadline by remember{mutableLongStateOf(0L)}
    var remaining by remember{mutableIntStateOf(0)}
    val focus=remember{FocusRequester()}
    LaunchedEffect(attempt){
        pair=null;loading=true;deadline=0;remaining=0;message="Gerando código seguro..."
        try{val p=services.newPair();deadline=android.os.SystemClock.elapsedRealtime()+p.ttlMs;remaining=((p.ttlMs+999)/1000).toInt();pair=p;loading=false;message="Escaneie o QR Code ou insira o código no seu dispositivo."
            while(android.os.SystemClock.elapsedRealtime()<deadline){val account=services.pollPair(p);if(account!=null){onAccount(account);return@LaunchedEffect};delay(2000L)}
            pair=null;message="Código expirado. Gere outro."
        }catch(e:CancellationException){throw e}catch(e:Exception){pair=null;message="Não foi possível conectar. Gere outro código.";android.util.Log.w("NexoPair",e.javaClass.simpleName)}finally{loading=false}
    }
    LaunchedEffect(deadline){if(deadline>0)while(true){remaining=((deadline-android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0L)+999L).div(1000L).toInt();if(remaining==0)break;delay(200L)}}
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.64f)),contentAlignment=Alignment.Center){
        Column(Modifier.width(u.space(1000)).background(Brush.linearGradient(listOf(androidx.compose.ui.graphics.lerp(Color.Black,accent,.36f),Color(0xFF171417))),u.round(28)).border(u.space(1),Color.White.copy(alpha=.25f),u.round(28)).padding(u.space(35)),verticalArrangement=Arrangement.spacedBy(u.space(24))){
            Row(Modifier.fillMaxWidth().height(u.space(72)),verticalAlignment=Alignment.CenterVertically){Artwork(if(BuildConfig.STATION_SLUG=="positivafm")R.drawable.splash_positiva else R.drawable.splash_interativa,Modifier.size(u.space(100),u.space(72)));Copy("Entre com sua conta",u,36,700,Modifier.weight(1f),align=TextAlign.Center);GlassButton(u,"",Modifier.size(u.space(48)).focusRequester(focus),icon="left",onClick=onClose)}
            Box(Modifier.fillMaxWidth().height(u.space(355)),contentAlignment=Alignment.Center){val p=pair;if(loading){Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(18))){NativeSpinner(u,Modifier.size(u.space(64)));Copy(message,u,23,400)}}else if(p!=null&&remaining>0){Row(Modifier.fillMaxSize(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(30))){NativeQr("https://housemix.nexobrasil.net/"+BuildConfig.STATION_SLUG+"/pair?code="+p.code,Modifier.size(u.space(350)).clip(u.round(14)));Box(Modifier.width(u.space(1)).height(u.space(300)).background(Color.White.copy(alpha=.25f)));Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(17))){Copy("Código de acesso",u,27,600);Box(Modifier.fillMaxWidth().height(u.space(100)).background(Brush.linearGradient(listOf(accent,androidx.compose.ui.graphics.lerp(accent,Color.Black,.35f))),u.round(18)),contentAlignment=Alignment.Center){Copy(p.displayCode,u,72,700)};Copy(message,u,23,400,lines=4)}}}else Copy(if(remaining==0&&p!=null)"Código expirado. Gere outro." else message,u,25,400,lines=3,align=TextAlign.Center)}
            Box(Modifier.fillMaxWidth().height(u.space(1)).background(Color.White.copy(alpha=.22f)))
            Row(Modifier.fillMaxWidth().height(u.space(65)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.SpaceBetween){Copy(if(pair!=null)"%02d:%02d".format(remaining/60,remaining%60) else "--:--",u,32,600);GlassButton(u,"Novo código",Modifier.height(u.space(58)),accent=accent,enabled=!loading){attempt++}}
        }
    }
    LaunchedEffect(Unit){withFrameNanos{};runCatching{focus.requestFocus()}}
}
@Composable internal fun NativeLike(u:TvUnits,services:NativeServices,account:JSONObject?,owner:String,title:String,artist:String,cover:String,modifier:Modifier,buttonModifier:Modifier=Modifier,videoStyle:Boolean=false,enabled:Boolean=true,accent:Color=Color(0xFFF20D0F)){
    val user=account.str("id")
    val nexoV8Login=LocalNexoV8GuestLogin.current
    val rewards=LocalNexoRewards.current
    val songKey=listOf(owner,user,title,artist).joinToString("|")
    var localLiked by remember(songKey){mutableStateOf(services.v27CachedRows("likes:$owner:$user")?.any{it.str("titulo").equals(title,true)&&it.str("artista").equals(artist,true)}==true)}
    val liked=rewards?.v31Likes?.get(songKey)?:localLiked
    fun setLiked(value:Boolean){localLiked=value;rewards?.v31Likes?.set(songKey,value)}
    var busy by remember(user,title,artist){mutableStateOf(false)}
    var msg by remember(user,title,artist){mutableStateOf("")}
    val scope=rememberCoroutineScope()
    LaunchedEffect(owner,user,title,artist){if(owner.isNotBlank()&&user.isNotBlank())try{val remote=services.liked(owner,user,title,artist);if(rewards?.v31Pending?.containsKey(songKey)!=true)setLiked(remote)}catch(e:CancellationException){throw e}catch(_:Exception){}}
    var focused by remember{mutableStateOf(false)}
    val controlsEnabled=LocalControlsEnabled.current
    val active=controlsEnabled&&enabled&&owner.isNotBlank()&&!title.equals("Ao vivo",true)&&title.isNotBlank()&&artist.isNotBlank()&&!title.contains("intervalo",true)
    fun toggleNow(){
        if(busy||rewards?.v31Pending?.isNotEmpty()==true)return
        if(user.isBlank()){if(nexoV8Login!=null)nexoV8Login()else msg=NEXO_V8_LOGIN;return}
        val before=liked;val previousTotal=rewards?.total;val wanted=!before;busy=true;setLiked(wanted);msg="";rewards?.v31Pending?.set(songKey,true)
        rewards?.v31Preview(if(wanted)1.0 else -1.0,if(videoStyle)218f else 320f,if(videoStyle)539f else 516f)
        (rewards?.v31Scope?:scope).launch{try{val confirmed=services.v31SetLike(owner,user,title,artist,cover,wanted);setLiked(confirmed);rewards?.read()}catch(e:CancellationException){throw e}catch(_:Exception){setLiked(before);msg="Não foi possível salvar.";rewards?.v31Rollback(previousTotal);rewards?.read()}finally{busy=false;rewards?.v31Pending?.remove(songKey)}}
    }
    if(videoStyle){
        val focusZoom by androidx.compose.animation.core.animateFloatAsState(if(focused&&active)1.05f else 1f,tween(300),label="videoMusicZoom")
        Row(modifier.then(buttonModifier).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}.graphicsLayer{scaleX=focusZoom;scaleY=focusZoom}.r27FocusRing(u,focused&&active,20).clip(u.round(20)).background(glass).clickable(enabled=active){toggleNow()}.padding(u.space(12)),verticalAlignment=Alignment.CenterVertically){
            Artwork(safeImage(cover),Modifier.size(u.space(144)).clip(u.round(22)),scale=ContentScale.Crop)
            Spacer(Modifier.width(u.space(18)));Column(Modifier.weight(1f)){Copy("tocando",u,18,700,color=accent);NativeTrackText(u,title,artist,40,29,u.space(2));if(msg.isNotBlank())Copy(msg,u,17)};Spacer(Modifier.width(u.space(14)));FlatHeart(liked,Modifier.size(u.space(38)));Spacer(Modifier.width(u.space(14)))
        };return
    }
    Box(modifier.then(buttonModifier).onFocusChanged{focused=it.isFocused}.focusProperties{canFocus=active}
        .r27FocusRing(u,focused&&active,36)
        .clip(u.round(36)).background(glass)
        .clickable(enabled=active){toggleNow()}.semantics{contentDescription=if(liked)"Remover curtida" else "Curtir música"},contentAlignment=Alignment.Center){
        Crossfade(cover,modifier=Modifier.fillMaxSize(),animationSpec=tween(350),label="audioCover"){url->
            Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){if(url.isNotBlank())Artwork(safeImage(url),Modifier.fillMaxSize(),scale=ContentScale.Crop)else Symbol("music",Modifier.size(u.space(100)))}
        }
        Box(Modifier.size(u.space(70)).background(Color.Black.copy(alpha=.48f),CircleShape),contentAlignment=Alignment.Center){FlatHeart(liked,Modifier.size(u.space(40)))}
        if(msg.isNotBlank())Copy(msg,u,18,500,Modifier.align(Alignment.BottomCenter).background(Color.Black.copy(alpha=.7f),u.round(10)).padding(u.space(10)),lines=2)
    }
}
@Composable internal fun NativeCommunity(u:TvUnits,panel:String,owner:String,services:NativeServices,account:JSONObject?,chatAds:List<JSONObject> = emptyList(),accent:Color=Color.White,emptyFocus:FocusRequester=remember{FocusRequester()},chatHelp:Int=0){
    val context=LocalContext.current
    val device=remember{val prefs=context.getSharedPreferences("native_tv_settings",0);prefs.getString("chat_device",null)?:UUID.randomUUID().toString().also{prefs.edit().putString("chat_device",it).apply()}}
    if(panel=="chat"){
        R20CommunityChat(u,owner,services,account,chatAds,chatHelp)
    }else{
        R20CommunityVoting(u,panel,owner,services,account,accent,emptyFocus)
    }
}

@Composable private fun R20CommunityChat(u:TvUnits,owner:String,services:NativeServices,account:JSONObject?,chatAds:List<JSONObject>,chatHelp:Int){
    var msg by remember{mutableStateOf("Carregando...")}
    var messages by remember{mutableStateOf<List<JSONObject>>(emptyList())}
    var qr by remember{mutableStateOf(false)}
    LaunchedEffect(owner,account.str("id")){
        while(true){
            try{messages=services.chat(owner);msg=if(messages.isEmpty())"Aguardando mensagens dos ouvintes." else ""}
            catch(e:CancellationException){throw e}catch(_:Exception){msg="Não foi possível carregar. Tentando novamente."}
            delay(5000L)
        }
    }
    Column(Modifier.fillMaxSize(),horizontalAlignment=Alignment.CenterHorizontally){
        val listState=rememberLazyListState();val qrBack=remember{FocusRequester()}
        val chatRows=remember(messages,chatAds){nativeChatRows(messages,chatAds)}
        var chatFocused by remember{mutableStateOf(false)}
        val chatInteraction=remember{MutableInteractionSource()}
        val chatHovered by chatInteraction.collectIsHoveredAsState()
        var dots by remember{mutableIntStateOf(1)}
        LaunchedEffect(messages.isEmpty(),msg){if(messages.isEmpty()&&msg.startsWith("Aguardando"))while(true){delay(400);dots=dots%3+1}}
        LaunchedEffect(messages.lastOrNull()?.str("id"),chatRows.size){if(chatRows.isNotEmpty())listState.animateScrollToItem(chatRows.lastIndex)}
        LaunchedEffect(qr){if(qr){withFrameNanos{};runCatching{qrBack.requestFocus()}}}
        BackHandler(qr){qr=false}
        Box(Modifier.fillMaxWidth().weight(1f).background(Color.Black.copy(alpha=.20f),u.round(16))){
            LazyColumn(Modifier.fillMaxSize().padding(u.space(10)),state=listState,verticalArrangement=Arrangement.spacedBy(u.space(10))){
                itemsIndexed(chatRows,key={index,row->row.key}){_,entry->val m=entry.media;if(entry.ad)NativeInteractionBanner(u,m,interactive=false)else Column(Modifier.fillMaxWidth().background(Color.White.copy(alpha=.08f),u.round(12)).padding(u.space(8))){Copy(m.str("nome"),u,19,600);Copy(m.str("message"),u,19,400,lines=5)}}
            }
            if(messages.isEmpty()&&msg.startsWith("Aguardando")&&!qr)Box(Modifier.align(Alignment.BottomCenter).background(Color.Black.copy(alpha=.36f),u.round(14)).padding(horizontal=u.space(16),vertical=u.space(14))){Copy("Aguardando mensagens dos ouvintes"+".".repeat(dots)+" ".repeat(3-dots),u,19,300,lines=2,align=TextAlign.Center)}
            if(qr)Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.58f),u.round(16)),contentAlignment=Alignment.Center){
                Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(24))){
                    NativeQr("https://housemix.nexobrasil.net/"+BuildConfig.STATION_SLUG+"/pair?mode=chat&radio="+owner,Modifier.size(u.space(225)).clip(u.round(14)),compact=true)
                    GlassButton(u,"",Modifier.size(u.space(54)).focusRequester(qrBack),icon="left"){qr=false}
                }
            }
        }
        var inviteVisible by remember{mutableStateOf(true)}
        LaunchedEffect(chatHelp){inviteVisible=true;delay(5000);inviteVisible=false}
        AnimatedVisibility(inviteVisible&&!qr,enter=fadeIn(tween(250))+expandVertically(tween(300)),exit=fadeOut(tween(250))+shrinkVertically(tween(300))){
            Box(Modifier.fillMaxWidth().padding(top=u.space(12)),contentAlignment=Alignment.Center){
                Row(Modifier.height(u.space(48)).clip(u.round(24)).background(Color.White.copy(alpha=.12f)).padding(horizontal=u.space(12)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.Center){
                    Symbol("chat",Modifier.size(u.space(24)));Spacer(Modifier.width(u.space(9)));Copy("Participe do chat pelo celular!",u,18,400,lines=1,align=TextAlign.Center)
                }
            }
        }
        if(msg.isNotBlank()&&!msg.startsWith("Opa,")&&!msg.startsWith("Aguardando"))Copy(msg,u,19,400,lines=3)
    }
}

@Composable private fun FlatHeart(liked:Boolean,modifier:Modifier){Canvas(modifier){val w=size.width;val h=size.height;val heart=Path().apply{moveTo(w*.50f,h*.86f);cubicTo(w*.41f,h*.79f,w*.10f,h*.57f,w*.10f,h*.34f);cubicTo(w*.10f,h*.10f,w*.36f,h*.06f,w*.50f,h*.27f);cubicTo(w*.64f,h*.06f,w*.90f,h*.10f,w*.90f,h*.34f);cubicTo(w*.90f,h*.57f,w*.59f,h*.79f,w*.50f,h*.86f);close()};if(liked)drawPath(heart,Color(0xFFF20D0F))else drawPath(heart,Color.White,style=Stroke(w*.065f,join=StrokeJoin.Round))}}

// NEXO_V7_FOUR

// NEXO_V8_GUEST_CHANNELS

// NEXO_LOCAL_V10_20261202

// NEXO_LOCAL_V11_20261202

// NEXO_LOCAL_V12_20261202

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V15_20261202

// NEXO_LOCAL_V20_20261202

// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V31_20261203

// NEXO_POSITIVA_RODADA_15
