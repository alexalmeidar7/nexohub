package br.com.nexobrasil.nexoplayer.nativecore

import android.content.SharedPreferences
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.ui.input.key.*
import androidx.compose.animation.core.*
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusProperties
import androidx.activity.compose.BackHandler
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.tv.material3.Text
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.json.JSONArray
import java.net.URL
import java.net.URLEncoder
import java.net.HttpURLConnection
import java.text.Normalizer
import java.util.Locale

internal fun readWeatherLocation(prefs:SharedPreferences):JSONObject?=runCatching{JSONObject(prefs.getString("location",null)?:return null)}.getOrNull()
private fun norm(s:String)=Normalizer.normalize(s,Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase(Locale.ROOT)
private suspend fun getJson(url:String):JSONObject=withContext(Dispatchers.IO){
    val c=URL(url).openConnection() as HttpURLConnection
    try {c.connectTimeout=5000;c.readTimeout=7000;check(c.responseCode in 200..299);JSONObject(c.inputStream.bufferedReader().use{it.readText()})}finally{c.disconnect()}
}
private val states=mapOf("AC" to "Acre","AL" to "Alagoas","AP" to "Amapá","AM" to "Amazonas","BA" to "Bahia","CE" to "Ceará","DF" to "Distrito Federal","ES" to "Espírito Santo","GO" to "Goiás","MA" to "Maranhão","MT" to "Mato Grosso","MS" to "Mato Grosso do Sul","MG" to "Minas Gerais","PA" to "Pará","PB" to "Paraíba","PR" to "Paraná","PE" to "Pernambuco","PI" to "Piauí","RJ" to "Rio de Janeiro","RN" to "Rio Grande do Norte","RS" to "Rio Grande do Sul","RO" to "Rondônia","RR" to "Roraima","SC" to "Santa Catarina","SP" to "São Paulo","SE" to "Sergipe","TO" to "Tocantins")
internal fun matchCepCity(rows:List<JSONObject>,city:String,state:String,uf:String):JSONObject? {
    if(city.isBlank()||state.isBlank()||uf.isBlank())return null
    return rows.firstOrNull { row ->
        val country=norm(row.str("country"))
        val code=row.str("country_code").uppercase(Locale.ROOT)
        val actualState=norm(row.str("admin1"))
        val name=norm(row.str("name"))
        val lat=row.optDouble("latitude");val lon=row.optDouble("longitude")
        (if(code.isNotBlank())code=="BR" else country in setOf("brasil","brazil","br")) &&
            actualState in setOf(norm(state),norm(uf)) && name==norm(city) &&
            lat.isFinite()&&lon.isFinite()&&lat in -90.0..90.0&&lon in -180.0..180.0
    }
}
private val coverCache=mutableMapOf<String,String>()
private val coverMisses=mutableMapOf<String,Long>()
private val verifiedHistoryCovers=mutableMapOf<String,String>()
private fun historyCoverKey(song:JSONObject)=coverKey(song.str("musica"))+"|"+coverKey(song.str("artista"))
internal fun cachedHistoryCover(song:JSONObject?):String=if(song==null)"" else verifiedHistoryCovers[historyCoverKey(song)].orEmpty()
internal fun historyNormalized(s:String)=coverKey(s)
private fun coverKey(s:String)=norm(s).replace(Regex("[^\\p{L}\\p{N}]+")," ").trim()
private suspend fun coverFor(title:String,artist:String):String {
    if(title.isBlank()||artist.isBlank())return ""
    val key=coverKey(title)+"|"+coverKey(artist)
    coverCache[key]?.let{return it}
    if((coverMisses[key]?:0L)>System.currentTimeMillis())return ""
    val result=try{getJson("https://itunes.apple.com/search?country=BR&media=music&entity=song&limit=25&term="+URLEncoder.encode("$artist $title","UTF-8"))}catch(e:CancellationException){throw e}catch(_:Exception){JSONObject()}
    fun matches(a:String,b:String):Boolean{val x=coverKey(a);val y=coverKey(b);return x.isNotBlank()&&y.isNotBlank()&&(x.contains(y)||y.contains(x))}
    val found=result.rows("results").firstOrNull{matches(it.str("artistName"),artist)&&matches(it.str("trackName"),title)}
    var url=found.str("artworkUrl100").replace("100x100bb","600x600bb")
    if(url.isBlank())try{val dz=getJson("https://api.deezer.com/search?q="+URLEncoder.encode("$artist $title","UTF-8"));url=dz.rows("data").firstOrNull{matches(it.optJSONObject("artist").str("name"),artist)&&matches(it.str("title"),title)}?.optJSONObject("album").str("cover_big")}catch(e:CancellationException){throw e}catch(_:Exception){}
    if(url.isNotBlank()){if(coverCache.size>=250)coverCache.clear();coverCache[key]=url}else{if(coverMisses.size>=250)coverMisses.clear();coverMisses[key]=System.currentTimeMillis()+300_000L}
    return url
}
private data class SearchHit(val kind:String,val title:String,val sub:String,val image:String,val destination:Screen)
private fun searchHits(payload:JSONObject?,history:List<JSONObject>):List<SearchHit> = buildList {
    payload.rows("channels").filter{R28Rules.ownedActive(payload.str("userId"),it.str("user_id"),it.optBoolean("active",false))}.forEach{add(SearchHit("Canal",it.str("name"),it.str("catalog_name"),it.str("cover_url"),when(it.str("type")){"audio_live"->Screen.AUDIO;"video_live"->Screen.VIDEO;else->Screen.CATALOG}))}
    payload.rows("apresentadores").forEach{add(SearchHit("Apresentador",it.str("nome"),"Apresentador da rádio",it.str("foto"),Screen.SCHEDULE))}
    payload.rows("programas").forEach{add(SearchHit("Programa",it.str("nome"),it.str("horario_inicio").take(5)+" – "+it.str("horario_fim").take(5),it.str("thumb").ifBlank{it.str("capa")},Screen.SCHEDULE))}
    history.forEach{add(SearchHit("Música tocada",it.str("musica"),it.str("artista"),it.str("capa_url"),Screen.HISTORY))}
}.filter{it.title.isNotBlank()}.distinctBy{it.kind+"|"+it.title+"|"+it.sub}

@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable internal fun InteractionCards(u:TvUnits,onPanel:(String)->Unit,onClose:()->Unit,sparkFocus:FocusRequester,home:Boolean,audio:Boolean=false) {
    val focus=remember{FocusRequester()}
    val cardFocus=remember{listOf(focus)+List(5){FocusRequester()}}
    val labels=listOf(Triple("lyrics","letra da\nmúsica","mic"),Triple("chat","chat","chat"),Triple("poll","enquete","poll"),Triple("weather","previsão do tempo","sun"),Triple("history","músicas tocadas","history"),Triple("battle","batalha musical","battle"))
    var entered by remember{mutableStateOf(false)}
    LaunchedEffect(Unit){entered=true}
    // Six cards (6*188 + 5*23) end at x=1717, just 20 units before the spark.
    AnimatedVisibility(entered,modifier=u.at(474,896,1243,152),enter=slideInHorizontally(tween(360,easing=FastOutSlowInEasing)){it/10}+fadeIn(tween(360))){
    Row(Modifier.fillMaxSize(),horizontalArrangement=Arrangement.spacedBy(u.space(23)),verticalAlignment=Alignment.Bottom){
        labels.forEachIndexed{i,item->
            var focused by remember{mutableStateOf(false)}
            val shape=u.round(28)
            Column(Modifier.focusRequester(cardFocus[i]).focusProperties{left=cardFocus[(i+labels.size-1)%labels.size];right=cardFocus[(i+1)%labels.size];up=FocusRequester.Cancel;down=FocusRequester.Cancel}.onPreviewKeyEvent{e->if(e.type==KeyEventType.KeyDown&&e.key==Key.DirectionDown){onClose();true}else false}.size(u.space(188),u.space(152)).r27FocusRing(u,focused,20).clip(shape).onFocusChanged{focused=it.isFocused}.background(interactionGlass,shape).border(u.space(1),Color.White.copy(alpha=.16f),shape).clickable{onPanel(item.first)}.padding(u.space(20)),verticalArrangement=Arrangement.SpaceBetween){
                Copy(item.second,u,18,400,lines=2)
                InteractionThinIcon(item.third,focused,Modifier.size(u.space(46)).align(Alignment.End))
            }
        }
    }
    }
    if(!home) GlassButton(u,"",u.at(1737,934,76,76).focusRequester(sparkFocus),icon="spark",onClick=onClose)
    LaunchedEffect(entered){if(entered){withFrameNanos{};withFrameNanos{};runCatching{focus.requestFocus()}}}
}
@Composable private fun InteractionThinIcon(kind:String,focused:Boolean,modifier:Modifier){
    val phase=remember{Animatable(0f)}
    LaunchedEffect(focused){phase.snapTo(0f);if(focused)while(true){phase.animateTo(1f,tween(if(kind=="sun")6000 else 1700,easing=LinearEasing));phase.snapTo(0f)}}
    Canvas(modifier.graphicsLayer{
        val wave=kotlin.math.sin(phase.value*2f*kotlin.math.PI.toFloat())
        if(kind=="sun")rotationZ=phase.value*360f else if(kind=="chat"){scaleX=1f+.055f*wave;scaleY=scaleX}else if(kind=="mic"||kind=="battle")rotationZ=4f*wave else translationY=1.5f*wave
    }){
        val w=size.width;val h=size.height;val sw=w*.045f;val white=Color.White
        fun pt(x:Float,y:Float)=Offset(x*w,y*h)
        fun l(x:Float,y:Float,a:Float,b:Float)=drawLine(white,pt(x,y),pt(a,b),sw,StrokeCap.Round)
        fun poly(vararg points:Pair<Float,Float>){val path=Path();points.forEachIndexed{i,p->if(i==0)path.moveTo(p.first*w,p.second*h)else path.lineTo(p.first*w,p.second*h)};drawPath(path,white,style=Stroke(sw,cap=StrokeCap.Round,join=StrokeJoin.Round))}
        fun round(x:Float,y:Float,a:Float,b:Float,r:Float){drawRoundRect(white,pt(x,y),Size(a*w,b*h),androidx.compose.ui.geometry.CornerRadius(w*r),style=Stroke(sw))}
        when(kind){
            "mic"->{round(.36f,.10f,.28f,.48f,.14f);drawArc(white,0f,180f,false,pt(.24f,.25f),Size(.52f*w,.48f*h),style=Stroke(sw,cap=StrokeCap.Round));l(.5f,.73f,.5f,.90f);l(.33f,.90f,.67f,.90f)}
            "chat"->{round(.12f,.14f,.76f,.59f,.12f);poly(.26f to .73f,.26f to .89f,.48f to .73f)}
            "poll"->{for(i in 0..2){val y=.22f+i*.27f;poly(.10f to y,.18f to y+.07f,.30f to y-.07f);l(.41f,y,.90f,y)}}
            "sun"->{drawCircle(white,w*.23f,pt(.5f,.5f),style=Stroke(sw));for(i in 0..7){val a=i*kotlin.math.PI/4;val c=kotlin.math.cos(a).toFloat();val s=kotlin.math.sin(a).toFloat();l(.5f+.34f*c,.5f+.34f*s,.5f+.46f*c,.5f+.46f*s)}}
            "history"->{l(.10f,.19f,.73f,.19f);l(.10f,.40f,.60f,.40f);l(.10f,.61f,.38f,.61f);l(.69f,.35f,.69f,.77f);l(.69f,.35f,.89f,.43f);drawOval(white,pt(.48f,.68f),Size(.21f*w,.18f*h),style=Stroke(sw))}
            else->{poly(.13f to .12f,.80f to .79f,.92f to .79f);poly(.87f to .12f,.20f to .79f,.08f to .79f);l(.63f,.79f,.79f,.63f);l(.21f,.63f,.37f,.79f)}
        }
    }
}

@Composable private fun InputBox(u:TvUnits,value:String,onChange:(String)->Unit,placeholder:String,modifier:Modifier=Modifier,numeric:Boolean=false) {
    BasicTextField(value,onChange,modifier.clip(u.round(18)).background(Color(0xFF303030)).padding(u.space(16)),singleLine=true,textStyle=u.referenceText(23).copy(color=Color.White),cursorBrush=SolidColor(Color.White),keyboardOptions=KeyboardOptions(keyboardType=if(numeric)KeyboardType.Number else KeyboardType.Text),decorationBox={inner->Box{if(value.isEmpty())Copy(placeholder,u,23,400,color=Color.White.copy(alpha=.55f));inner()}})
}
// Keep these composables small: Android ART on older TVs rejects oversized
// Compose-generated methods with incompatible register types (VerifyError).
@Composable internal fun NativePanel(u:TvUnits,panel:String,payload:JSONObject?,track:JSONObject?,history:List<JSONObject>,loading:Boolean,error:Boolean,forecast:JSONObject?,lyrics:String?,cep:String,api:HouseMixClient,owner:String?,accent:Color,onClose:()->Unit,onCepSaved:(String,JSONObject)->Unit,onOpen:(Screen)->Unit,services:NativeServices,account:JSONObject?,onAccount:(JSONObject)->Unit,historyAd:JSONObject?=null,panelAd:JSONObject?=null,chatAds:List<JSONObject> = emptyList(),pinned:Boolean=false,onPin:()->Unit={},preview:Boolean=false,panelBottom:Int=850) {
    val focus=remember(panel){FocusRequester()}
    when(panel){
        "pair" -> NativePairPanel(u,services,onClose,onAccount,accent)
        "search","cep" -> NativeSearchCepPanel(u,panel,payload,history,loading,cep,api,onClose,onCepSaved,onOpen,focus)
        else -> NativeInteractionPanel(u,panel,track,history,loading,error,forecast,lyrics,owner,accent,onClose,services,account,historyAd,panelAd,chatAds,pinned,onPin,preview,focus,panelBottom)
    }
    LaunchedEffect(panel,loading,history.isNotEmpty(),forecast!=null){
        if(panel!="pair"&&!preview&&!pinned&&panel!="chat"&&panel!="poll"&&panel!="battle")runCatching{focus.requestFocus()}
    }
}

@Composable private fun NativeSearchCepPanel(u:TvUnits,panel:String,payload:JSONObject?,history:List<JSONObject>,loading:Boolean,cep:String,api:HouseMixClient,onClose:()->Unit,onCepSaved:(String,JSONObject)->Unit,onOpen:(Screen)->Unit,focus:FocusRequester){
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.58f)),contentAlignment=Alignment.Center){
        Column(Modifier.width(u.space(if(panel=="cep")580 else 760)).clip(u.round(26)).background(glass).padding(u.space(if(panel=="cep")32 else 20)),verticalArrangement=Arrangement.spacedBy(u.space(if(panel=="cep")20 else 12)),horizontalAlignment=if(panel=="cep")Alignment.CenterHorizontally else Alignment.Start){
            if(panel=="search") NativeSearchContent(u,payload,history,loading,onClose,onOpen,focus)
            else NativeCepContent(u,cep,api,onClose,onCepSaved,focus)
        }
    }
}

@Composable private fun ColumnScope.NativeSearchContent(u:TvUnits,payload:JSONObject?,history:List<JSONObject>,loading:Boolean,onClose:()->Unit,onOpen:(Screen)->Unit,focus:FocusRequester){
    val context=LocalContext.current
    val prefs=remember{context.getSharedPreferences("native_tv_settings",0)}
    var query by remember{mutableStateOf("")}
    var recent by remember{mutableStateOf(runCatching{JSONArray(prefs.getString("recent_searches","[]")).let{a->(0 until a.length()).map{a.getString(it)}}}.getOrDefault(emptyList()))}
    val hits=remember(query,payload,history){if(query.isBlank())emptyList() else searchHits(payload,history).filter{norm(it.title+" "+it.sub).contains(norm(query.trim()))}.take(24)}
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(12))){
        Box(Modifier.weight(1f).height(u.space(60)).background(Color(0xFF303030),u.round(18)).padding(u.space(12)),contentAlignment=Alignment.CenterStart){Copy(query.ifBlank{"Buscar em tudo..."},u,23)}
        GlassButton(u,"",Modifier.size(u.space(50)),icon="left",onClick=onClose)
    }
    Column(verticalArrangement=Arrangement.spacedBy(u.space(5))){
        listOf("QWERTYUIOP","ASDFGHJKL","ZXCVBNM","1234567890").forEachIndexed{r,line->Row(horizontalArrangement=Arrangement.spacedBy(u.space(4))){line.forEachIndexed{c,ch->GlassButton(u,ch.toString(),Modifier.size(u.space(62),u.space(46)).then(if(r==0&&c==0)Modifier.focusRequester(focus)else Modifier)){query=(query+ch).take(120)}}}}
        Row(horizontalArrangement=Arrangement.spacedBy(u.space(8))){GlassButton(u,"Espaço",Modifier.height(u.space(48))){query=(query+" ").take(120)};GlassButton(u,"⌫",Modifier.height(u.space(48))){query=query.dropLast(1)};GlassButton(u,"Limpar",Modifier.height(u.space(48))){query=""}}
    }
    LazyColumn(Modifier.heightIn(max=u.space(300)).clip(u.round(18)).background(Color(0xFF303030)).padding(u.space(16)),verticalArrangement=Arrangement.spacedBy(u.space(8))){
        if(query.isBlank()){
            item{Copy("Últimas pesquisas",u,18)}
            items(recent){term->GlassButton(u,term,Modifier.fillMaxWidth().height(u.space(60))){query=term}}
            if(recent.isEmpty())item{Copy("Suas últimas pesquisas aparecem aqui.",u,19)}
        }else{
            items(hits){hit->
                Row(Modifier.fillMaxWidth().height(u.space(76)).clip(u.round(16)).background(Color(0xFF404040)).clickable{
                    val term=query.trim();recent=(listOf(term)+recent.filter{it!=term}).take(3);prefs.edit().putString("recent_searches",JSONArray(recent).toString()).apply()
                    onClose();onOpen(hit.destination)
                }.padding(u.space(10)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(16))){
                    Artwork(safeImage(hit.image),Modifier.size(u.space(56)).clip(u.round(8)),scale=ContentScale.Crop)
                    Column{Copy(hit.title,u,21,500);Copy(hit.kind+" · "+hit.sub,u,17)}
                }
            }
            if(hits.isEmpty())item{Copy(if(loading)"Carregando…" else "Nenhum conteúdo encontrado.",u,19)}
        }
    }
}

@Composable private fun ColumnScope.NativeCepContent(u:TvUnits,cep:String,api:HouseMixClient,onClose:()->Unit,onCepSaved:(String,JSONObject)->Unit,focus:FocusRequester){
    val scope=rememberCoroutineScope()
    var digits by remember{mutableStateOf(cep)}
    var msg by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var city by remember{mutableStateOf("")}
    LaunchedEffect(digits){city="";msg="";if(digits.length==8){delay(300);try{val a=getJson("https://viacep.com.br/ws/$digits/json/");if(!a.optBoolean("erro"))city=a.str("localidade")+" / "+a.str("uf")}catch(e:CancellationException){throw e}catch(_:Exception){}}}
    Box(Modifier.fillMaxWidth().height(u.space(64)),contentAlignment=Alignment.Center){Copy("Configurar tempo pelo CEP",u,27,600,Modifier.fillMaxWidth().padding(horizontal=u.space(50)),lines=2,align=TextAlign.Center);GlassButton(u,"",Modifier.align(Alignment.CenterEnd).size(u.space(44)),icon="left",onClick=onClose)}
    Copy("Informe seu CEP para buscar o tempo da sua região.",u,22,400,lines=2,align=TextAlign.Center)
    Box(Modifier.fillMaxWidth().height(u.space(92)).background(Color(0xFF303030),u.round(18)),contentAlignment=Alignment.Center){
        Copy(if(digits.isEmpty())"00000-000" else digits.take(5)+(if(digits.length>5)"-"+digits.drop(5)else ""),u,42,500)
    }
    Column(Modifier.align(Alignment.CenterHorizontally),verticalArrangement=Arrangement.spacedBy(u.space(6))){
        listOf(listOf("1","2","3"),listOf("4","5","6"),listOf("7","8","9"),listOf("Limpar","0","⌫")).forEachIndexed{r,keys->
            Row(horizontalArrangement=Arrangement.spacedBy(u.space(8))){
                keys.forEachIndexed{c,k->
                    GlassButton(u,k,Modifier.size(u.space(128),u.space(52)).then(if(cep.length!=8&&r==0&&c==0)Modifier.focusRequester(focus)else Modifier),enabled=!busy){
                        digits=when(k){"Limpar"->"";"⌫"->digits.dropLast(1);else->(digits+k).take(8)}
                    }
                }
            }
        }
    }
    Copy(if(city.isNotBlank())"Tempo para: $city" else msg,u,20,400,lines=3,align=TextAlign.Center)
    GlassButton(u,if(busy)"localizando..." else "salvar CEP",Modifier.width(u.space(330)).height(u.space(66)).then(if(cep.length==8)Modifier.focusRequester(focus)else Modifier),enabled=!busy){
        if(digits.length!=8)msg="Digite um CEP válido com 8 números." else {busy=true;msg="";scope.launch{
            try{
                onCepSaved(digits,nexoV23ResolveCep(api,digits))
            }catch(e:CancellationException){throw e}catch(e:Exception){msg=e.message?:"Não foi possível salvar o CEP."}finally{busy=false}
        }}
    }
    if(msg.isNotBlank())Copy(msg,u,19,400,lines=3,align=TextAlign.Center)
    Spacer(Modifier.height(u.space(12)))
}

@Composable private fun NativeInteractionPanel(u:TvUnits,panel:String,track:JSONObject?,history:List<JSONObject>,loading:Boolean,error:Boolean,forecast:JSONObject?,lyrics:String?,owner:String?,accent:Color,onClose:()->Unit,services:NativeServices,account:JSONObject?,historyAd:JSONObject?,panelAd:JSONObject?,chatAds:List<JSONObject>,pinned:Boolean,onPin:()->Unit,preview:Boolean,focus:FocusRequester,panelBottom:Int){
    Box(u.at(1350,155,470,(panelBottom-155+35).coerceAtLeast(300))){
        Column(Modifier.fillMaxSize().clip(u.round(24)).background(Color(0xFF27272A)).border(u.space(1),Color(0xFF49494D),u.round(24)).padding(u.space(14)),horizontalAlignment=Alignment.CenterHorizontally){
            val pinFocus=remember{FocusRequester()}
            var chatHelp by remember(panel){mutableIntStateOf(0)}
            NativeInteractionHeader(u,panel,track,history.isEmpty(),forecast?.optJSONObject("daily")?.optJSONArray("time")==null,pinned,onPin,preview,focus,onClose,pinFocus,{chatHelp++})
            Column(Modifier.weight(1f,fill=true).fillMaxWidth().clipToBounds(),horizontalAlignment=Alignment.CenterHorizontally){
                when(panel){
                    "history" -> NativeHistoryContent(u,history,track,loading,error,historyAd,services,account,owner,focus)
                    "weather" -> NativeWeatherContent(u,forecast,preview,focus)
                    "lyrics" -> NativeLyricsContent(u,lyrics,focus,pinFocus,track)
                    else -> if(owner!=null)NativeCommunity(u,panel,owner,services,account,chatAds,accent,focus,chatHelp) else Copy("Emissora indisponível.",u,23)
                }
            }
            if(safeImage(panelAd.str("url"))!=null){Spacer(Modifier.height(u.space(6)));NativeInteractionBanner(u,panelAd,interactive=!preview,alignBottom=true)}
        }
    }
}

@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable private fun NativeInteractionHeader(u:TvUnits,panel:String,track:JSONObject?,historyEmpty:Boolean,forecastEmpty:Boolean,pinned:Boolean,onPin:()->Unit,preview:Boolean,focus:FocusRequester,onClose:()->Unit,pinFocus:FocusRequester,onChatHelp:()->Unit){
    Row(Modifier.fillMaxWidth().height(u.space(64)).clip(u.round(30)).background(Color(0xFF38383B)).border(u.space(1),Color(0xFF505055),u.round(30)).padding(horizontal=u.space(10)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(6))){
        Box(Modifier.size(u.space(36)),contentAlignment=Alignment.Center){R19FixHeaderIcon(panel,Modifier.fillMaxSize())}
        Column(Modifier.weight(1f)){
            Copy(when(panel){"lyrics"->"Letra da música";"chat"->"Chat";"poll"->"Enquete";"battle"->"Batalha musical";"weather"->"Previsão do tempo";"history"->"Músicas tocadas";else->panel},u,23,700,lines=2)
        }
        if(!preview||panel=="weather"){
            GlassButton(u,"",Modifier.size(u.space(42)).focusRequester(pinFocus).then(if(panel=="poll"||panel=="battle"||(panel=="history"&&historyEmpty)||(panel=="weather"&&forecastEmpty))Modifier.focusRequester(focus)else Modifier).focusProperties{down=if(panel=="history"&&historyEmpty||panel=="weather"&&forecastEmpty)FocusRequester.Cancel else focus},icon="left",onClick=onClose)
        }
    }
    Spacer(Modifier.height(u.space(14)))
}

@Composable private fun ColumnScope.NativeHistoryContent(u:TvUnits,history:List<JSONObject>,track:JSONObject?,loading:Boolean,error:Boolean,historyAd:JSONObject?,services:NativeServices,account:JSONObject?,owner:String?,focus:FocusRequester){
    var index by remember{mutableIntStateOf(0)}
    var adStep by remember(historyAd.str("url")){mutableStateOf(false)}
    fun move(delta:Int){if(adStep){adStep=false;if(delta<0)return}else if(delta>0&&historyAd!=null&&(index+1)%5==0&&index<history.lastIndex){adStep=true;return};index=(index+delta).coerceIn(0,history.lastIndex.coerceAtLeast(0))}
    val song=history.getOrNull(index)
    val reward=LocalNexoRewards.current
    LaunchedEffect(index,adStep,reward){if(!adStep&&song!=null)reward?.visitHistory(song)}
    val context=LocalContext.current
    LaunchedEffect(index/5,history){val start=(index/5+1)*5;for(next in history.drop(start).take(5)){if(cachedHistoryCover(next).isBlank())resolveHistoryCover(context,next,track)}}
    if(song==null){Copy(if(loading)"Carregando músicas tocadas..." else if(error)"Histórico indisponível" else "Nenhuma música registrada.",u,23,400,lines=3)}
    else{
        Box(Modifier.fillMaxWidth().height(u.space(112)),contentAlignment=Alignment.Center){AnimatedContent(index to adStep,label="historyInfo"){state->val item=history.getOrNull(state.first);Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally){Copy(if(state.second)"publicidade" else item.str("horario").take(5),u,20,400,Modifier.fillMaxWidth(),align=TextAlign.Center);if(!state.second){Copy(item.str("musica").uppercase(),u,25,700,Modifier.fillMaxWidth(),lines=2,align=TextAlign.Center);Copy(item.str("artista").uppercase(),u,20,400,Modifier.fillMaxWidth(),lines=2,align=TextAlign.Center)}}}}
        val upFocus=remember{FocusRequester()};val downFocus=focus;val coverFocus=remember{FocusRequester()}
        val coverAvailable=!adStep&&song!=null&&owner.orEmpty().isNotBlank()&&song.str("musica").isNotBlank()&&song.str("artista").isNotBlank()
        GlassButton(u,"",Modifier.size(u.space(42)).focusRequester(upFocus).focusProperties{down=if(coverAvailable)coverFocus else downFocus},icon="up"){move(-1)}
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){
            val artSize=maxHeight.coerceAtMost(maxWidth-u.space(85)).coerceAtLeast(u.space(48))
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(12))){
                Column(verticalArrangement=Arrangement.spacedBy(u.space(8)),horizontalAlignment=Alignment.CenterHorizontally){repeat(minOf(5,history.size)){dot->Box(Modifier.size(u.space(12)).border(u.space(1),Color.White.copy(alpha=.65f),CircleShape).background(if(dot==index%5)Color.White else Color.Transparent,CircleShape))}}
                Box(Modifier.size(artSize).clip(u.round(52)),contentAlignment=Alignment.Center){
                    AnimatedContent(index to adStep,modifier=Modifier.fillMaxSize(),transitionSpec={val forward=targetState.first>initialState.first||targetState.first==initialState.first&&targetState.second;val dir=if(forward)1 else -1;(slideInVertically(tween(460,easing=FastOutSlowInEasing)){it*dir}+fadeIn(tween(250))) togetherWith (slideOutVertically(tween(460,easing=FastOutSlowInEasing)){-it*dir}+fadeOut(tween(300)))},label="r20HistoryVertical"){state->
                        val item=history.getOrNull(state.first)
                        if(state.second)Artwork(safeImage(historyAd.str("url")),Modifier.fillMaxSize(),scale=ContentScale.Fit)
                        else if(item!=null){var art by remember(item){mutableStateOf(cachedHistoryCover(item))};LaunchedEffect(item){if(art.isBlank())art=resolveHistoryCover(context,item,track)};NativeLike(u,services,account,owner.orEmpty(),item.str("musica"),item.str("artista"),art,Modifier.fillMaxSize(),buttonModifier=if(state==(index to adStep))Modifier.focusRequester(coverFocus).focusProperties{up=upFocus;down=downFocus}else Modifier,enabled=state==(index to adStep)&&coverAvailable)}
                    }
                }
            }
        }
        GlassButton(u,"",Modifier.size(u.space(42)).focusRequester(downFocus).focusProperties{up=if(coverAvailable)coverFocus else upFocus},icon="down"){move(1)}
        Box(Modifier.fillMaxWidth().height(u.space(34))){Copy((index+1).toString()+"/"+history.size,u,19,500,Modifier.align(Alignment.CenterEnd))}
    }
}

@Composable private fun ColumnScope.NativeWeatherContent(u:TvUnits,forecast:JSONObject?,preview:Boolean,focus:FocusRequester){
    val d=forecast?.optJSONObject("daily");val dates=d?.optJSONArray("time");val current=forecast?.optJSONObject("current")
    fun daily(key:String,i:Int):Double?=d?.optJSONArray(key)?.optDouble(i)?.takeIf{it.isFinite()}
    fun metric(v:Double?,suffix:String):String=v?.let{if(suffix==" mm")String.format(Locale("pt","BR"),"%.1f",it)+suffix else kotlin.math.round(it).toInt().toString()+suffix}?:"—"
    fun description(code:Int):String=when(code){0->"Céu limpo";1->"Predomínio de sol";2->"Parcialmente nublado";3->"Céu encoberto";45,48->"Neblina";51,53,55,56,57->"Garoa";61,63,65,66,67->"Chuva";80,81,82->"Pancadas de chuva";95,96,99->"Possibilidade de temporais";71,73,75,77,85,86->"Neve";else->"Condição não informada"}
    var expanded by remember{mutableIntStateOf(-1)}
    val weatherList=rememberLazyListState()
    LaunchedEffect(expanded){if(expanded>=0){
        delay(340L)
        val item=weatherList.layoutInfo.visibleItemsInfo.firstOrNull{it.index==expanded}
        val overflow=item?.let{it.offset+it.size-weatherList.layoutInfo.viewportEndOffset}?:0
        if(item==null||overflow>0||item.offset<weatherList.layoutInfo.viewportStartOffset)weatherList.animateScrollToItem(expanded)
    }}
    Row(Modifier.fillMaxWidth().padding(bottom=u.space(12)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(8))){
        Row(Modifier.weight(1f).height(u.space(88)).clip(u.round(15)).background(Color(0xFF333336)).border(u.space(1),Color(0xFF454549),u.round(15)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.Center){NativeWeatherIcon(current?.optInt("weather_code",-1)?:-1,Modifier.size(u.space(49)),isDay=current?.optInt("is_day",1)!=0);Spacer(Modifier.width(u.space(6)));Copy(metric(current?.optDouble("temperature_2m")?.takeIf{it.isFinite()},"°"),u,42,700)}
        Row(Modifier.weight(1f).height(u.space(88)).clip(u.round(15)).background(Color(0xFF333336)).border(u.space(1),Color(0xFF454549),u.round(15)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.Center){R19FixHeaderIcon("rain",Modifier.size(u.space(38)));Spacer(Modifier.width(u.space(6)));Copy(metric(daily("precipitation_probability_max",0),"%"),u,37,700)}
    }
    if(dates==null)Copy("Previsão indisponível.",u,22) else BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()){
      // NEXO_POS_WEATHER_SPACE_FIXED
      val n=minOf(7,dates.length()); val dayHeight=((maxHeight-u.space(8+8*(n-1).coerceAtLeast(0)))/n.coerceAtLeast(1)).coerceAtLeast(u.space(45))
      LazyColumn(Modifier.fillMaxSize(),state=weatherList,verticalArrangement=Arrangement.spacedBy(u.space(8)),contentPadding=PaddingValues(vertical=u.space(4))){
        items(n){i->
          val code=d?.optJSONArray("weather_code")?.optInt(i,-1)?:-1;val date=forecastDayLabel(dates.optString(i));var focused by remember{mutableStateOf(false)};val shape=u.round(14)
          Column(Modifier.fillMaxWidth()){
            Row((if(i==0&&!preview)Modifier.focusRequester(focus)else Modifier).fillMaxWidth().height(dayHeight).onFocusChanged{focused=it.isFocused}.r27FocusRing(u,focused,15).clip(shape).background(if(focused)Color(0xFF404044)else Color(0xFF303033)).clickable(enabled=!preview){expanded=if(expanded==i)-1 else i}.padding(horizontal=u.space(10)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(9))){
              NativeWeatherIcon(code,Modifier.size(u.space(36)));Column(Modifier.weight(1f)){Copy(date.second.take(3).replaceFirstChar{it.uppercase()},u,21,600);Copy(date.first,u,15,400)};Copy(metric(daily("temperature_2m_min",i),"°")+" / "+metric(daily("temperature_2m_max",i),"°"),u,21,500);Symbol(if(expanded==i)"up" else "down",Modifier.size(u.space(18)))
            }
            androidx.compose.animation.AnimatedVisibility(expanded==i,enter=androidx.compose.animation.expandVertically(tween(300)),exit=androidx.compose.animation.shrinkVertically(tween(300))){Column(Modifier.fillMaxWidth().padding(horizontal=u.space(10),vertical=u.space(10)),verticalArrangement=Arrangement.spacedBy(u.space(5))){Copy(description(code),u,20,600);Copy("Chuva: "+metric(daily("precipitation_probability_max",i),"%")+"  ·  "+metric(daily("precipitation_sum",i)," mm"),u,18)}}
          }
        }
      }
    }
}

@Composable private fun ColumnScope.NativeLyricsContent(u:TvUnits,lyrics:String?,focus:FocusRequester,pinFocus:FocusRequester,track:JSONObject?){
    if(!lyrics.isNullOrBlank()&&!r20LyricsStatus(lyrics)){Copy(track.str("titulo"),u,23,600,lines=2);Copy(track.str("artista"),u,19,400,lines=2)}
    Spacer(Modifier.height(u.space(8)))
    Box(Modifier.fillMaxWidth().height(u.space(1)).background(Color.White.copy(alpha=.28f)))
    Spacer(Modifier.height(u.space(14)))
    val scroll=rememberScrollState();val scope=rememberCoroutineScope();val distance=with(androidx.compose.ui.platform.LocalDensity.current){u.space(140).roundToPx()}
    LaunchedEffect(lyrics){scroll.scrollTo(0)}
    Column(Modifier.weight(1f).fillMaxWidth().focusRequester(focus).onPreviewKeyEvent{event->if(event.type==KeyEventType.KeyDown){when(event.key){Key.DirectionUp->{if(scroll.value==0){runCatching{pinFocus.requestFocus()}}else scope.launch{scroll.animateScrollTo((scroll.value-distance).coerceAtLeast(0),tween(300))};true};Key.DirectionDown->{if(scroll.value>=scroll.maxValue)false else{scope.launch{scroll.animateScrollTo((scroll.value+distance).coerceAtMost(scroll.maxValue),tween(300))};true}};Key.DirectionRight->{runCatching{pinFocus.requestFocus()};true};else->false}}else false}.focusable().verticalScroll(scroll)){if(lyrics.isNullOrBlank()||r20LyricsStatus(lyrics))Box(Modifier.fillMaxWidth().height(u.space(420)),contentAlignment=Alignment.Center){Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(18))){R19WaveIcon(Modifier.size(u.space(100),u.space(48)));Copy(lyrics?:"Carregando letra...",u,23,400,lines=3,align=TextAlign.Center)}}else Text(lyrics,style=u.referenceText(22),color=Color.White)}
}

@Composable internal fun NativeSyncPanel(u:TvUnits,status:SyncStatus,manual:Long?,onSave:(Long?)->Unit,onCalibrate:()->Unit,canCalibrate:Boolean,onClose:()->Unit){
    val focus=remember{FocusRequester()}
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.58f)),contentAlignment=Alignment.Center){
        Column(Modifier.width(u.space(820)).background(Color(0xFF242529),u.round(28)).padding(u.space(36)),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(u.space(24))){
            GlassButton(u,"",Modifier.align(Alignment.End).size(u.space(54)).focusRequester(focus),icon="left",onClick=onClose)
            Copy("Smart Sync",u,32,700)
            Copy(status.mode+(status.delaySeconds?.let{" · "+it+" s"}?:""),u,24,600,align=TextAlign.Center)
            Copy("A sincronização automática usa o relógio ou os metadados do streaming. Sem referência, ajuste somente esta TV e este canal.",u,22,400,lines=4,align=TextAlign.Center)
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(20))){
                GlassButton(u,"− 1 s",Modifier.height(u.space(58))){onSave(((manual?:0L)-1000L).coerceAtLeast(0L))}
                Copy(manual?.let{String.format(java.util.Locale.US,"%.1f s",it/1000.0)}?:"Automático",u,26,600)
                GlassButton(u,"+ 1 s",Modifier.height(u.space(58))){onSave(((manual?:0L)+1000L).coerceAtMost(120000L))}
            }
            GlassButton(u,"Sincronizar agora",Modifier.height(u.space(62)),enabled=canCalibrate){onCalibrate()}
            Copy("Pressione quando a nova música começar a tocar.",u,19,400,align=TextAlign.Center)
            GlassButton(u,"Usar automático",Modifier.height(u.space(58))){onSave(null)}
        }
    }
    LaunchedEffect(Unit){focus.requestFocus()}
}

internal suspend fun resolveHistoryCover(context:android.content.Context,song:JSONObject,track:JSONObject?=null):String{
    val key=historyCoverKey(song);verifiedHistoryCovers[key]?.let{return it}
    val prefs=context.getSharedPreferences("native_history_cover_v2",0)
    suspend fun usable(url:String)=try{context.imageLoader.execute(ImageRequest.Builder(context).data(url).size(350,350).build()) is SuccessResult}catch(e:CancellationException){throw e}catch(_:Exception){false}
    val direct=listOf(prefs.getString(key,"").orEmpty(),song.str("capa_url"),song.str("capa"),song.str("cover_url"),song.str("artwork_url"),song.str("album_cover"),if(song.str("musica")==track.str("titulo")&&song.str("artista")==track.str("artista"))track.str("capa")else "").mapNotNull{safeImage(it)}.distinct()
    var result=""
    for(url in direct){if(usable(url)){result=url;break}}
    if(result.isBlank()){
        val artist=song.str("artista");val title=song.str("musica")
        val artists=(artist.split(Regex("(?i)\\s*(?:/|;|,|\\s+feat\\.?\\s+|\\s+ft\\.?\\s+|\\s+&\\s+|\\s+e\\s+)\\s*")).filter{it.isNotBlank()}+artist).distinct().take(5)
        for(name in artists){val url=coverFor(title,name);if(url.isNotBlank()&&usable(url)){result=url;break}}
    }
    if(result.isNotBlank()){if(verifiedHistoryCovers.size>=250)verifiedHistoryCovers.clear();verifiedHistoryCovers[key]=result;prefs.edit().putString(key,result).apply()}
    return result
}

internal fun forecastDayLabel(raw:String):Pair<String,String> = runCatching{val day=java.time.LocalDate.parse(raw);val locale=Locale("pt","BR");day.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM",locale)) to day.dayOfWeek.getDisplayName(java.time.format.TextStyle.FULL,locale)}.getOrDefault(raw to "")

@Composable internal fun NativeInteractionBanner(u:TvUnits,media:JSONObject?,interactive:Boolean=true,alignBottom:Boolean=false,fitBanner:Boolean=false){
    val reportStaticAd=LocalNativeAdMetric.current
    val placement=media.str("placement")
    val campaign=media.str("localCampaignId")
    val url=safeImage(media.str("url"))?:return
    val link=safeImage(media.str("link")).takeIf{interactive&&media?.optBoolean("clickable")==true}
    var focused by remember(url){mutableStateOf(false)}
    var qr by remember(url,link){mutableStateOf(false)}
    val shape=u.round(10)
    val controls=if(link!=null)Modifier.onFocusChanged{focused=it.isFocused;if(!focused)qr=false}.r27FocusRing(u,focused,18).clickable{qr=!qr;if(qr&&campaign.isNotBlank())reportStaticAd(placement,campaign,"qr_open")}else Modifier
    BackHandler(qr){qr=false}
    val bannerRatio=3.5f
    Box(Modifier.fillMaxWidth().aspectRatio(bannerRatio).then(controls).clip(shape),contentAlignment=Alignment.Center){
        coil.compose.AsyncImage(url,"Banner publicitário",Modifier.fillMaxSize().clip(shape),contentScale=ContentScale.Fit,alignment=Alignment.Center,onSuccess={if(campaign.isNotBlank())reportStaticAd(placement,campaign,"impression")})
        if(qr&&link!=null)Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.82f)),contentAlignment=Alignment.Center){NativeQr(link,Modifier.size(u.space(142)).clip(u.round(4)),compact=true)}
    }
}

// NEXO_HOME_P2_V1

private val nexoArtistPhotos=mutableMapOf<String,Pair<String,Long>>()
internal suspend fun nexoFindCurrentCover(title:String,artist:String):String = coverFor(title,artist)
internal suspend fun nexoFindArtistPhoto(artist:String):String {
    val key=coverKey(artist);if(key.isBlank())return ""
    nexoArtistPhotos[key]?.takeIf{it.second>System.currentTimeMillis()}?.let{return it.first}
    val url=try{
        val data=getJson("https://api.deezer.com/search/artist?q="+URLEncoder.encode(artist,"UTF-8"))
        val match=data.rows("data").firstOrNull{coverKey(it.str("name"))==key}
        match.str("picture_xl").ifBlank{match.str("picture_big")}
    }catch(e:CancellationException){throw e}catch(_:Exception){""}
    if(nexoArtistPhotos.size>=100)nexoArtistPhotos.clear()
    nexoArtistPhotos[key]=url to (System.currentTimeMillis()+if(url.isBlank())300_000L else 86_400_000L)
    return url
}

// NEXO_SPLASH_HOME_V1

// NEXO_HOME_SCHEDULE_V2

// NEXO_LOCAL_V11_20261202

// NEXO_LOCAL_V13_20261202

internal suspend fun nexoV23ResolveCep(api:HouseMixClient,digits:String):JSONObject {
    val a=getJson("https://viacep.com.br/ws/$digits/json/")
    check(!a.optBoolean("erro")&&a.str("localidade").isNotBlank()){"CEP não encontrado."}
    val state=a.str("estado").ifBlank{states[a.str("uf")].orEmpty()}
    val municipality=a.str("localidade")
    val candidates=api.geocode(municipality+", "+state+", Brasil").rows("results")
    val match=matchCepCity(candidates,municipality,state,a.str("uf"))
        ?:matchCepCity(api.geocode(municipality).rows("results"),municipality,state,a.str("uf"))
        ?:matchCepCity(getJson("https://geocoding-api.open-meteo.com/v1/search?name="+URLEncoder.encode(municipality,"UTF-8")+"&count=20&language=pt&format=json&countryCode=BR").rows("results"),municipality,state,a.str("uf"))
    check(match!=null){"Não foi possível confirmar a cidade e o estado."}
    return JSONObject().put("lat",match.optDouble("latitude")).put("lon",match.optDouble("longitude"))
}
// NEXO_LOCAL_V23_20261203

// NEXO_LOCAL_V26_20261203

// NEXO_POSITIVA_RODADA_15

@Composable internal fun R19WaveIcon(modifier:Modifier){Canvas(modifier){val heights=listOf(.2f,.4f,.65f,1f,.7f,.4f,.2f);heights.forEachIndexed{i,h->val x=size.width*(i+1)/8;drawLine(Color.White.copy(alpha=.38f),Offset(x,size.height*(1-h)/2),Offset(x,size.height*(1+h)/2),size.width*.035f,StrokeCap.Round)}}}

@Composable private fun R19FixHeaderIcon(panel:String,modifier:Modifier){
    Canvas(modifier){
        val w=size.width;val h=size.height;val c=Color.White;val stroke=w*.065f
        fun p(x:Float,y:Float)=Offset(w*x,h*y)
        fun l(x:Float,y:Float,a:Float,b:Float)=drawLine(c,p(x,y),p(a,b),stroke,StrokeCap.Round)
        when(panel){
            "lyrics","history"->{l(.40f,.75f,.40f,.19f);l(.40f,.19f,.82f,.09f);l(.82f,.09f,.82f,.65f);l(.40f,.33f,.82f,.23f);drawOval(c,p(.12f,.68f),Size(w*.28f,h*.20f),style=Stroke(stroke));drawOval(c,p(.54f,.58f),Size(w*.28f,h*.20f),style=Stroke(stroke))}
            "poll"->{for(i in 0..2){val x=.17f+i*.30f;val y=listOf(.44f,.12f,.31f)[i];drawRect(c,p(x,y),Size(w*.16f,h*(.86f-y)),style=Stroke(stroke))}}
            "weather"->{val path=Path().apply{moveTo(w*.22f,h*.76f);cubicTo(-w*.02f,h*.74f,w*.01f,h*.43f,w*.25f,h*.43f);cubicTo(w*.26f,h*.08f,w*.72f,h*.08f,w*.73f,h*.40f);cubicTo(w*1.02f,h*.36f,w*1.05f,h*.76f,w*.78f,h*.76f);close()};drawPath(path,c,style=Stroke(stroke,join=StrokeJoin.Round))}
            "rain"->{val path=Path().apply{moveTo(w*.5f,h*.10f);cubicTo(w*.42f,h*.28f,w*.17f,h*.51f,w*.17f,h*.65f);cubicTo(w*.17f,h*.99f,w*.83f,h*.99f,w*.83f,h*.65f);cubicTo(w*.83f,h*.51f,w*.58f,h*.28f,w*.5f,h*.10f);close()};drawPath(path,c,style=Stroke(stroke))}
            else->{l(.15f,.10f,.84f,.80f);l(.85f,.10f,.16f,.80f);l(.10f,.68f,.31f,.89f);l(.69f,.89f,.90f,.68f)}
        }
    }
}

private fun r20LyricsStatus(text:String)=text.startsWith("Letra indisponível")||text.startsWith("Não foi possível consultar")||text.startsWith("Letra não encontrada")
