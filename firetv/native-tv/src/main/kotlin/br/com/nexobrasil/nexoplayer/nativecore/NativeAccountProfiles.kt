@file:OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)

package br.com.nexobrasil.nexoplayer.nativecore

import androidx.activity.compose.BackHandler
import androidx.compose.ui.zIndex
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.fadeOut
import androidx.compose.animation.fadeIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.*
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import coil.compose.AsyncImage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.json.JSONArray
import java.util.UUID

private fun googleIdentity(account:JSONObject?)=account.rows("identities").firstOrNull{it.str("provider")=="google"}?.optJSONObject("identity_data")
internal fun nativeGooglePhoto(account:JSONObject?):String{
    val identity=googleIdentity(account);val meta=account?.optJSONObject("user_metadata")
    return listOf(identity.str("avatar_url"),identity.str("picture"),meta.str("avatar_url"),meta.str("picture")).firstOrNull{safeImage(it)!=null}.orEmpty()
}
internal fun nativeGoogleName(account:JSONObject?):String{
    val identity=googleIdentity(account);val meta=account?.optJSONObject("user_metadata")
    return listOf(identity.str("full_name"),identity.str("name"),meta.str("full_name"),meta.str("name"),account.str("email").substringBefore("@")).firstOrNull{it.isNotBlank()}.orEmpty()
}
private val profileAvatars=listOf(R.drawable.visitor_avatar,R.drawable.visitor_avatar_1,R.drawable.visitor_avatar_2,R.drawable.visitor_avatar_3,R.drawable.visitor_avatar_4,R.drawable.visitor_avatar_5,R.drawable.visitor_avatar_6,R.drawable.visitor_avatar_7,R.drawable.visitor_avatar_8)
private val profileAvatarPaths=listOf("/avatars/usr-default.png")+(1..8).map{"/avatars/usr-$it.png"}
internal fun nativeProfileAvatar(url:String):Any{
    val i=profileAvatarPaths.indexOf(url);return if(i>=0)profileAvatars[i] else safeImage(url)?:R.drawable.visitor_avatar
}
@Composable internal fun NativeAvatarImage(model:Any,modifier:Modifier){
    var failed by remember(model){mutableStateOf(false)}
    AsyncImage(if(failed)R.drawable.visitor_avatar else model,null,modifier,contentScale=ContentScale.Crop,onError={failed=true})
}
@Composable private fun AccountCircle(u:TvUnits,model:Any?,label:String,modifier:Modifier=Modifier,onClick:()->Unit){
    var focused by remember{mutableStateOf(false)}
    val active=LocalControlsEnabled.current
    val interaction=remember{MutableInteractionSource()};val hovered by interaction.collectIsHoveredAsState()
    val ring by animateFloatAsState(if(active&&(focused||hovered))1f else 0f,tween(180),label="profileRing")
    val profileChoice=NexoTvParity.enabled&&(label.startsWith("Entrar no perfil")||label=="Criar novo perfil")
    val profileScale by animateFloatAsState(if(profileChoice&&active&&focused)1.15f else 1f,tween(240,easing=FastOutSlowInEasing),label="profileScale12")
    val profileOpacity by animateFloatAsState(if(profileChoice&&!focused&&!hovered).65f else 1f,tween(240),label="profileOpacity12")
    Box(modifier.size(u.space(190)).graphicsLayer{alpha=profileOpacity}.onFocusChanged{focused=it.isFocused}.hoverable(interaction,enabled=active).clickable(interactionSource=interaction,indication=null,enabled=active,onClick=onClick).semantics{contentDescription=label},contentAlignment=Alignment.Center){
        Box(Modifier.size(u.space(164*profileScale)).border(u.space(3),Color.White.copy(alpha=ring),CircleShape).padding(u.space(7)).clip(CircleShape).background(glass),contentAlignment=Alignment.Center){
            if(model==null)Symbol("plus",Modifier.size(u.space(64)))else NativeAvatarImage(model,Modifier.fillMaxSize())
        }
    }
}
@Composable internal fun NativeAuthenticatedProfiles(u:TvUnits,logo:String?,accent:Color,focus:FocusRequester,mainName:String,mainAvatar:Any,profile:JSONObject?,owner:String?,account:JSONObject,services:NativeServices,onProfile:(JSONObject)->Unit,onSelect:(String)->Unit,onContinue:()->Unit,onLogout:()->Unit,leaving:Boolean=false,initialArea:Boolean=false,initialAreaId:String=""){
    var mode by remember{mutableStateOf("select")}
    var editId by remember{mutableStateOf("")}
    var name by remember{mutableStateOf("")}
    var avatar by remember{mutableStateOf("/avatars/usr-default.png")}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var mobileQr by remember{mutableStateOf(false)}
    var actionsOpen by remember{mutableStateOf(false)}
    val actionsFocus=remember{FocusRequester()}
    val mobileQrFocus=remember{FocusRequester()}
    var mobileQrWasOpen by remember{mutableStateOf(false)}
    LaunchedEffect(mobileQr){if(mobileQr){mobileQrWasOpen=true;withFrameNanos{};runCatching{mobileQrFocus.requestFocus()}}else if(mobileQrWasOpen){kotlinx.coroutines.delay(620);mobileQrWasOpen=false;runCatching{actionsFocus.requestFocus()}}}
    // NEXO_MINHA_POSITIVA_V1
    var confirmLogout by remember{mutableStateOf(false)}
    var confirmDelete by remember{mutableStateOf(false)}
    var showLikes by remember{mutableStateOf(false)}
    var accountTab by remember{mutableStateOf("Início")}
    var avatarPicker by remember{mutableStateOf(false)}
    var accountLikes by remember(owner,account.str("id")){mutableStateOf(services.v27CachedRows("likes:$owner:${account.str("id")}")?:emptyList())}
    var likesStatus by remember{mutableStateOf("Carregando…")}
    LaunchedEffect(mode,owner,account.str("id")){if(mode=="main"&&owner!=null){likesStatus=if(accountLikes.isEmpty())"Carregando…" else "";while(true){try{accountLikes=services.listAccountLikes(owner,account.str("id"));likesStatus=if(accountLikes.isEmpty())"Nenhuma música curtida." else ""}catch(e:CancellationException){throw e}catch(_:Exception){likesStatus="Não foi possível consultar as curtidas."};kotlinx.coroutines.delay(5000)}}}
    val scope=rememberCoroutineScope();val editFocus=remember{FocusRequester()};val cancelFocus=remember{FocusRequester()}
    val accountRewards=LocalNexoRewards.current
    val user=account.str("id");val subs=profile.rows("sub_profiles")
    val myStation=when(BuildConfig.STATION_SLUG){"positivafm"->"Minha Positiva";"interativafm"->"Minha Interativa";else->"Minha "+BuildConfig.STATION_NAME}
    val enabled=owner!=null&&user.isNotBlank()
    fun openEditor(target:JSONObject?=null,add:Boolean=false){actionsOpen=false;mobileQr=false;showLikes=false;accountTab="Início";avatarPicker=false;accountLikes=services.v27CachedRows("likes:$owner:${account.str("id")}")?:emptyList();likesStatus=if(accountLikes.isEmpty())"Carregando…" else "";editId=target.str("id");name=if(add)"" else target.str("name").ifBlank{mainName};avatar=(if(target==null&&!add)profile.str("avatar_url").ifBlank{nativeGooglePhoto(account)}else target.str("avatar_url")).ifBlank{"/avatars/usr-default.png"};mode=if(add)"add" else if(target==null)"main" else "sub";message=""}
    LaunchedEffect(initialArea,initialAreaId){if(initialArea){val target=initialAreaId.takeIf{it.isNotBlank()}?.let{id->subs.firstOrNull{it.str("id")==id}};openEditor(target)}}
    fun mutate(remove:Boolean=false){
        if(!enabled||busy||(!remove&&name.isBlank()))return
        val radio=owner?:return;val clean=name.trim();val currentMode=mode;val id=editId;val chosen=avatar
        busy=true;message="";scope.launch{
            try{
                val updated=services.updateListenerProfile(radio,user){before->
                    if(currentMode=="main")JSONObject().put("avatar_url",chosen)
                    else{
                        val list=before.rows("sub_profiles")
                        val next=when{
                            currentMode=="add"->list+JSONObject().put("id",UUID.randomUUID().toString()).put("name",clean).put("avatar_url",chosen)
                            remove->list.filterNot{it.str("id")==id}
                            else->{check(list.any{it.str("id")==id}){"Perfil não encontrado."};list.map{if(it.str("id")==id)JSONObject(it.toString()).put("name",clean).put("avatar_url",chosen)else it}}
                        }
                        JSONObject().put("sub_profiles",JSONArray(next))
                    }
                }
                onProfile(updated);if(remove)onSelect("");if(currentMode=="add"||remove)mode="select";avatarPicker=false;confirmDelete=false
            }catch(e:CancellationException){throw e}catch(e:Exception){message=e.message?:"Não foi possível salvar o perfil.";confirmDelete=false}finally{busy=false}
        }
    }
    BackHandler(mode!="select"||confirmLogout||confirmDelete||mobileQr||actionsOpen){if(!busy){when{mobileQr->mobileQr=false;actionsOpen->{actionsOpen=false;runCatching{actionsFocus.requestFocus()}};avatarPicker->avatarPicker=false;confirmLogout->confirmLogout=false;confirmDelete->confirmDelete=false;else->mode="select"}}}
    LaunchedEffect(mode,confirmLogout,confirmDelete){withFrameNanos{};runCatching{(if(confirmLogout||confirmDelete)cancelFocus else if(mode=="select")focus else editFocus).requestFocus()}}
    val enter=remember{Animatable(0f)};LaunchedEffect(mode){enter.snapTo(0f);enter.animateTo(1f,tween(420))}
    Box(Modifier.fillMaxSize().background(if(NexoTvParity.enabled&&mode=="select")Brush.linearGradient(listOf(Color.Black,Color.Black))else Brush.linearGradient(if(NexoTvParity.enabled)nexoStationPalette(accent)else listOf(accent,androidx.compose.ui.graphics.lerp(accent,Color.Black,.43f),Color(0xFF111114))))){
        if(mode=="select"&&NexoTvParity.enabled) R18ProfileBackdrop(accent)
        Artwork(logo?:if(BuildConfig.STATION_SLUG=="positivafm")R.drawable.splash_positiva else R.drawable.splash_interativa,u.at(100,64,100,90))
        Copy(if(mode=="select")"Escolha seu perfil ou crie um novo" else if(mode=="add")"Criar novo perfil" else myStation,u,30,300,u.at(220,94,1450,60))
        if(mode=="select"){
            CompositionLocalProvider(LocalControlsEnabled provides (!confirmLogout&&!confirmDelete)){
                Column(u.at(180,250,1560,755).verticalScroll(rememberScrollState()).padding(vertical=u.space(25)),verticalArrangement=Arrangement.spacedBy(u.space(20))){
                    Row(profileEntrance(u,0,leaving),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(24))){
                        AccountCircle(u,mainAvatar,"Entrar no perfil $mainName",Modifier.focusRequester(focus)){onSelect("");onContinue()}
                        Column(verticalArrangement=Arrangement.spacedBy(u.space(8))){
                            Copy(mainName,u,29,600,lines=2)
                            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(12))){
                                Box(Modifier.background(Color.White.copy(alpha=.15f),CircleShape).padding(horizontal=u.space(14),vertical=u.space(5))){Copy("Conta Google",u,18)}
                                GlassButton(u,"Sair",Modifier.height(u.space(34)),enabled=enabled){confirmLogout=true}
                                GlassButton(u,"",Modifier.size(u.space(44)).focusRequester(actionsFocus),icon=if(actionsOpen)"minus" else "plus",enabled=enabled){actionsOpen=!actionsOpen}
                                AnimatedVisibility(actionsOpen,enter=fadeIn(tween(220))+slideInHorizontally(tween(280)){it/4},exit=fadeOut(tween(180))){Row(horizontalArrangement=Arrangement.spacedBy(u.space(12))){GlassButton(u,myStation,Modifier.height(u.space(44)),enabled=enabled){openEditor()};GlassButton(u,"Acessar no celular",Modifier.height(u.space(44)),enabled=enabled){mobileQr=!mobileQr}}}
                            }
                        }
                    }
                    subs.forEachIndexed{index,sub->key(sub.str("id")){
                        Row(profileEntrance(u,index+1,leaving),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(24))){
                            AccountCircle(u,nativeProfileAvatar(sub.str("avatar_url")),"Entrar no perfil "+sub.str("name")){onSelect(sub.str("id"));onContinue()}
                            Column(verticalArrangement=Arrangement.spacedBy(u.space(8))){Copy(sub.str("name"),u,29,600);GlassButton(u,myStation,Modifier.height(u.space(44)),enabled=enabled){openEditor(sub)}}
                        }
                    }}
                    Row(profileEntrance(u,subs.size+1,leaving),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(24))){
                        AccountCircle(u,null,"Criar novo perfil"){if(enabled)openEditor(add=true)}
                        Copy("Novo perfil",u,29,500)
                    }
                }
            }
        }else if(mode=="add"){
            Column(u.at(180,235,1000,680).graphicsLayer{alpha=enter.value},verticalArrangement=Arrangement.spacedBy(u.space(24))){
                if(mode=="add"){
                    Copy("Nome do perfil",u,25,500)
                    BasicTextField(name,{name=it.take(60)},Modifier.focusRequester(editFocus).fillMaxWidth().background(Color.Black.copy(alpha=.55f),u.round(18)).padding(u.space(22)),singleLine=true,enabled=!busy,textStyle=u.referenceText(28,400).copy(color=Color.White),cursorBrush=SolidColor(Color.White))
                }else{Copy(name,u,32,500);Copy("Dados cadastrais: edição pelo celular.",u,20,300);if(mode=="main"){val city=listOf(profile.str("cidade"),profile.str("estado")).filter{it.isNotBlank()}.joinToString(" / ");if(city.isNotBlank())Copy(city,u,20,300)}}
                run{
                    Copy("Escolher avatar",u,25,500)
                    LazyRow(horizontalArrangement=Arrangement.spacedBy(u.space(12)),contentPadding=PaddingValues(u.space(10))){items(if(mode=="main")listOfNotNull(nativeGooglePhoto(account).takeIf{it.isNotBlank()})+profileAvatarPaths else profileAvatarPaths){path->AccountCircle(u,nativeProfileAvatar(path),"Selecionar avatar",if(path==(if(mode=="main")listOfNotNull(nativeGooglePhoto(account).takeIf{it.isNotBlank()})+profileAvatarPaths else profileAvatarPaths).firstOrNull()&&mode!="add")Modifier.focusRequester(editFocus)else Modifier){avatar=path}}}
                }
                Row(horizontalArrangement=Arrangement.spacedBy(u.space(18))){
                    GlassButton(u,if(busy)"Salvando…" else if(mode=="add")"Criar perfil" else "Salvar",Modifier.height(u.space(64)),enabled=!busy&&name.isNotBlank()&&enabled){mutate()}
                    GlassButton(u,"Cancelar",Modifier.height(u.space(64)),enabled=!busy){mode="select"}
                    if(mode=="sub")GlassButton(u,"Excluir perfil",Modifier.height(u.space(64)),enabled=!busy){confirmDelete=true}
                    if(mode=="main")GlassButton(u,"Sair da conta Google",Modifier.height(u.space(64)),enabled=!busy){confirmLogout=true}
                }
                if(message.isNotBlank())Copy(message,u,21,500,lines=3)
            }
            NativeAvatarImage(nativeProfileAvatar(avatar),u.at(1340,285,280,280).clip(CircleShape))
        }else{
            Box(Modifier.fillMaxSize().graphicsLayer{alpha=((enter.value-.25f)/.75f).coerceIn(0f,1f)}){
            NativeMyStation(u,mode=="main",name,avatar,profile,account,accountTab,{accountTab=it;showLikes=it=="Músicas curtidas"&&mode=="main"},avatarPicker,{avatarPicker=it},busy,message,editFocus,{chosen->avatar=chosen;scope.launch{try{val radio=owner?:return@launch;busy=true;val updated=services.updateListenerProfile(radio,user){before->if(mode=="main")JSONObject().put("avatar_url",chosen)else JSONObject().put("sub_profiles",JSONArray(before.rows("sub_profiles").map{if(it.str("id")==editId)JSONObject(it.toString()).put("avatar_url",chosen)else it}))};onProfile(updated);avatarPicker=false;message=""}catch(e:CancellationException){throw e}catch(_:Exception){message="Não foi possível salvar o avatar."}finally{busy=false}}},{confirmLogout=true},{confirmDelete=true},{mode="select"},accountLikes,likesStatus,NativeAccountActions(services,owner,user),{song->scope.launch{try{val radio=owner?:return@launch;val before=accountRewards?.read();services.removeAccountLike(radio,user,song.str("id"));accountRewards?.confirm(before,320f,520f);accountLikes=accountLikes.filterNot{it.str("id")==song.str("id")};likesStatus=if(accountLikes.isEmpty())"Nenhuma música curtida." else ""}catch(e:CancellationException){throw e}catch(_:Exception){likesStatus="Não foi possível remover a curtida."}}})
            }
            if(enter.value<.25f)NexoMyStationSkeleton(u,mode=="main")
        }
        AnimatedVisibility(visible=mobileQr&&mode=="select",modifier=if(NexoTvParity.enabled)u.at(1600,695,245,245) else u.at(1090,244,245,245),enter=slideInHorizontally(tween(620,easing=FastOutSlowInEasing)){it+it/2}+fadeIn(tween(420)),exit=slideOutHorizontally(tween(620,easing=FastOutSlowInEasing)){it+it/2}+fadeOut(tween(500))){
            var qrFocused by remember{mutableStateOf(false)}
            Box(Modifier.fillMaxSize().focusRequester(mobileQrFocus).onFocusChanged{qrFocused=it.isFocused}.focusProperties{left=FocusRequester.Cancel;right=FocusRequester.Cancel;up=FocusRequester.Cancel;down=FocusRequester.Cancel}.border(u.space(3),Color.White.copy(alpha=if(qrFocused)1f else 0f),u.round(19)).clickable{mobileQr=false}.padding(u.space(7)).semantics{contentDescription="Fechar QR Code"}){
                NativeQr("https://housemix.nexobrasil.net/"+BuildConfig.STATION_SLUG+"/pair?resume=1",Modifier.fillMaxSize().clip(u.round(16)))
            }
        }
        if(confirmLogout||confirmDelete)Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.64f)),contentAlignment=Alignment.Center){
            Column(Modifier.width(u.space(580)).background(interactionGlass,u.round(28)).padding(u.space(35)),verticalArrangement=Arrangement.spacedBy(u.space(20))){
                Copy(if(confirmLogout)"Sair da conta Google?" else "Excluir este perfil?",u,30,600)
                Copy(if(confirmLogout)"Você poderá conectar novamente pelo QR Code." else "A conta Google e os demais perfis serão preservados.",u,21,400,lines=3)
                Row(horizontalArrangement=Arrangement.spacedBy(u.space(18))){GlassButton(u,"Cancelar",Modifier.height(u.space(54)).focusRequester(cancelFocus),enabled=!busy){confirmLogout=false;confirmDelete=false};GlassButton(u,if(confirmLogout)"Sair" else "Excluir",Modifier.height(u.space(54)),enabled=!busy){if(confirmLogout){confirmLogout=false;onLogout()}else mutate(true)}}
            }
        }
        Copy("V - "+BuildConfig.VERSION_NAME.substringBefore("-"),u,18,400,u.at(1200,1008,620,30),color=Color.White.copy(alpha=.6f),align=androidx.compose.ui.text.style.TextAlign.End)
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable private fun NativeMyStation(u:TvUnits,main:Boolean,name:String,avatar:String,profile:JSONObject?,account:JSONObject,tab:String,onTab:(String)->Unit,picker:Boolean,onPicker:(Boolean)->Unit,busy:Boolean,message:String,focus:FocusRequester,onAvatar:(String)->Unit,onLogout:()->Unit,onDelete:()->Unit,onBack:()->Unit,likes:List<JSONObject>,likesStatus:String,actions:NativeAccountActions,onUnlike:(JSONObject)->Unit){
    val topContext=androidx.compose.ui.platform.LocalContext.current
    val topRevision=NexoV23Top10.mutationRevision
    LaunchedEffect(tab,topRevision,actions.owner,account.str("id")){val owner=actions.owner;if(tab=="Músicas curtidas"&&owner!=null&&account.str("id").isNotBlank()){kotlinx.coroutines.delay(250);try{NexoV23Top10.sync(topContext,actions.services,owner,account.str("id"))}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){}}}
    val tabFocus=remember{List(4){FocusRequester()}}
    var contentFocused by remember{mutableStateOf(false)}
    val tabs=listOf("Início","Amigos","Músicas curtidas","Top ouvintes")
    val currentTabIndex=tabs.indexOf(tab).coerceAtLeast(0)
    val backTabFocus=remember{FocusRequester()}
    var pendingTab by remember{mutableStateOf<String?>(null)}
    val privacyFocus=remember{FocusRequester()}
    var privacyRevision by remember{mutableIntStateOf(0)}
    val warmContext=androidx.compose.ui.platform.LocalContext.current
    LaunchedEffect(actions.owner,account.str("id")){val owner=actions.owner?:return@LaunchedEffect;val user=account.str("id");if(user.isBlank())return@LaunchedEffect;try{val songs=actions.services.listAccountLikes(owner,user);for(song in songs.take(10)){val cover=safeImage(song.str("capa"))?:continue;coil.Coil.imageLoader(warmContext).enqueue(coil.request.ImageRequest.Builder(warmContext).data(cover).size(320,320).build())}}catch(e:CancellationException){throw e}catch(_:Exception){}}
    LaunchedEffect(pendingTab){val wanted=pendingTab?:return@LaunchedEffect; if(!NexoTvParity.enabled)kotlinx.coroutines.delay(180L);if(tab!=wanted)onTab(wanted)}
    BackHandler(enabled=!picker&&contentFocused&&tab in tabs.drop(1)){runCatching{tabFocus[currentTabIndex].requestFocus()}}
    Box(u.at(180,195,1560,800)){
        Column(Modifier.fillMaxSize().padding(u.space(10)),verticalArrangement=Arrangement.spacedBy(u.space(24))){
            Row(Modifier.padding(u.space(8)),horizontalArrangement=Arrangement.spacedBy(u.space(18)),verticalAlignment=Alignment.CenterVertically){
                GlassButton(u,"Voltar",Modifier.height(u.space(58)).focusRequester(backTabFocus).focusProperties{right=tabFocus[0]},icon="left",onClick=onBack)
                tabs.forEachIndexed{i,t->GlassButton(u,t,Modifier.height(u.space(58)).focusRequester(tabFocus[i]).then(if(i==0)Modifier.focusRequester(focus)else Modifier).focusProperties{left=if(i==0)backTabFocus else tabFocus[i-1];right=if(i<tabs.lastIndex)tabFocus[i+1]else if(tab=="Top ouvintes")privacyFocus else FocusRequester.Cancel}.onFocusChanged{if(it.isFocused)pendingTab=t},outline=tab==t){pendingTab=t;if(tab!=t)onTab(t)}}
                androidx.compose.animation.AnimatedVisibility(visible=tab=="Top ouvintes",enter=androidx.compose.animation.slideInHorizontally(tween(250)){it/3}+androidx.compose.animation.fadeIn(tween(250)),exit=androidx.compose.animation.slideOutHorizontally(tween(200)){it/3}+androidx.compose.animation.fadeOut(tween(200))){NativeV25RankingPrivacy(u,actions.services,actions.owner,account.str("id"),onChanged={privacyRevision++},modifier=Modifier.focusRequester(privacyFocus).focusProperties{left=tabFocus.last()})}
            }
            // No full-pane animation when a remote key crosses the tabs.
            val stableLikesScroll=remember { object:androidx.compose.foundation.gestures.BringIntoViewSpec {
                override fun calculateScrollDistance(offset:Float,size:Float,containerSize:Float):Float {
                    if(offset>=0f&&offset+size<=containerSize)return 0f
                    if(size>=containerSize&&offset<=0f&&offset+size>=containerSize)return 0f
                    return if(offset<0f)offset else (offset+size-containerSize).coerceAtLeast(0f)
                }
            } }
            val defaultScrollSpec=androidx.compose.foundation.gestures.LocalBringIntoViewSpec.current
            CompositionLocalProvider(androidx.compose.foundation.gestures.LocalBringIntoViewSpec provides (if(tab=="Músicas curtidas")stableLikesScroll else defaultScrollSpec)) {
            Column(Modifier.weight(1f).fillMaxWidth().onFocusChanged{contentFocused=it.hasFocus}.focusGroup().then(if(tab=="Top ouvintes"||tab=="Músicas curtidas")Modifier else Modifier.verticalScroll(rememberScrollState())),verticalArrangement=Arrangement.spacedBy(u.space(24))){
            when(tab){
                "Início"->{
                    Row(horizontalArrangement=Arrangement.spacedBy(u.space(36)),verticalAlignment=Alignment.CenterVertically){
                        var focused by remember{mutableStateOf(false)}
                        val source=remember{MutableInteractionSource()};val hovered by source.collectIsHoveredAsState()
                        Box(Modifier.size(u.space(185)).onFocusChanged{focused=it.isFocused}.hoverable(source).clip(CircleShape).clickable(enabled=!busy){onPicker(true)},contentAlignment=Alignment.Center){
                            NativeAvatarImage(nativeProfileAvatar(avatar),Modifier.fillMaxSize())
                            if(focused||hovered)Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent,Color.Black.copy(alpha=.80f)))),contentAlignment=Alignment.BottomCenter){Copy("▣  Alterar",u,19,400,Modifier.padding(bottom=u.space(25)))}
                        }
                        Column(verticalArrangement=Arrangement.spacedBy(u.space(12))){
                            Copy(name,u,36,600)
                            val rewards=LocalNexoRewards.current;val total=rewards?.total
                            val counter=remember(name){Animatable(total?.toFloat()?:0f)}
                            LaunchedEffect(name,total){if(total!=null)counter.animateTo(total.toFloat(),tween(1500,easing=FastOutSlowInEasing))}
                            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(9))){
                                NativeV22Coin(u,Modifier.size(u.space(42)))
                                if(total==null&&rewards?.initialLoading==true)NexoSkeleton(u,Modifier.size(u.space(150),u.space(26))) else if(total==null)Copy("Pontuação indisponível",u,23,400) else Copy(nativePointsLabel(if(counter.value.toDouble()<total) kotlin.math.floor(counter.value.toDouble()) else total)+" pontos",u,23,400)
                            }
                            if(main)GlassButton(u,"Sair da conta Google",Modifier.height(u.space(44)),enabled=!busy,onClick=onLogout)
                            else GlassButton(u,"Excluir perfil",Modifier.height(u.space(44)),enabled=!busy,onClick=onDelete)
                        }
                    }
                    Copy("Dados cadastrais",u,29,600)
                    val fields=if(main)listOf("Nome completo" to name,"E-mail" to profile.str("email").ifBlank{account.str("email")},"CPF" to profile.str("cpf"),"Data de nascimento" to profile.str("data_nascimento"),"WhatsApp" to profile.str("whatsapp"),"Sexo" to profile.str("sexo"),"Cidade" to profile.str("cidade"),"Estado" to profile.str("estado"),"Setor / Bairro" to profile.str("setor"),"CEP" to profile.str("cep"))else listOf("Nome" to name)
                    fields.chunked(3).forEach{group->Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(u.space(24))){group.forEach{(label,value)->Column(Modifier.weight(1f).border(u.space(1),Color.White.copy(alpha=.65f),u.round(14)).padding(u.space(15)),verticalArrangement=Arrangement.spacedBy(u.space(5))){Copy(label,u,18,400);Copy(value.ifBlank{"Não informado"},u,23,500,lines=2)}}}}
                    Copy("Para editar os dados cadastrais, acesse Minha Rádio pelo celular.",u,22,400)
                }
                "Amigos"->NativeFriends(u,actions.services,actions.owner,account.str("id"))
                "Top ouvintes"->NativeV23Ranking(u,actions.services,actions.owner,account.str("id"),nativeProfileAvatar(profile.str("avatar_url").takeUnless{it=="/avatars/usr-default.png"}.orEmpty().ifBlank{nativeGooglePhoto(account)}),privacyRevision,privacyFocus)
                else->{
                    if(!main)Copy("Curtidas individuais deste perfil ainda não estão disponíveis.",u,23,400)
                    else{
                        val likeKeys=likes.map{it.str("id")+"|"+it.str("titulo")+"|"+it.str("artista")}
                        val cardRequesters=remember(likeKeys){List(likes.size){FocusRequester()}}
                        val firstCard=cardRequesters.firstOrNull()
                        val hasLikes=likes.isNotEmpty()
                        // Keep focus on the tab; DOWN enters the list.
                        if(likesStatus=="Carregando…"&&likes.isEmpty())NexoLikesSkeleton(u)
                        else{
                            if(likesStatus.isNotBlank())Copy(likesStatus,u,23,400)
                            val rows=remember(likeKeys){likes.chunked(5)}
                            androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxWidth().weight(1f),verticalArrangement=Arrangement.spacedBy(u.space(4)),contentPadding=PaddingValues(vertical=u.space(8))){items(rows.size){r->val songs=rows[r];Row(Modifier.fillMaxWidth().padding(horizontal=u.space(26),vertical=u.space(12)),horizontalArrangement=Arrangement.spacedBy(u.space(28))){songs.forEachIndexed{c,song->key(song.str("id")){Column(Modifier.weight(1f).padding(vertical=u.space(16)).zIndex(if(r==0&&c==0)1f else 0f)){NativeLikedSongRow(u,song,cardRequesters[r*5+c],cardRequesters.getOrNull(r*5+c-1).takeIf{c>0},cardRequesters.getOrNull(r*5+c+1).takeIf{c<4},actions.services,actions.owner,account.str("id"),afterAdd=cardRequesters.getOrNull(r*5+c+1)?:cardRequesters[r*5+c]){onUnlike(song)}}}};repeat(5-songs.size){Spacer(Modifier.weight(1f))}}}}
                        }
                    }
                }
            }
            if(message.isNotBlank())Copy(message,u,22,400)
            }
            }
        }
        if(picker){
            Box(Modifier.align(Alignment.Center).width(u.space(1320)).background(interactionGlass,u.round(32)).padding(u.space(22))){
                val first=remember{FocusRequester()}
                LaunchedEffect(Unit){withFrameNanos{};runCatching{first.requestFocus()}}
                Column(verticalArrangement=Arrangement.spacedBy(u.space(16))){
                    val choices=(if(main)listOfNotNull(nativeGooglePhoto(account).takeIf{it.isNotBlank()})else emptyList())+profileAvatarPaths
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(12))){LazyRow(Modifier.weight(1f),horizontalArrangement=Arrangement.spacedBy(u.space(12)),contentPadding=PaddingValues(u.space(8))){items(choices){path->AccountCircle(u,nativeProfileAvatar(path),"Selecionar avatar",if(path==choices.first())Modifier.focusRequester(first)else Modifier){if(!busy)onAvatar(path)}}};GlassButton(u,"",Modifier.size(u.space(60)),icon="left"){onPicker(false)}}
                }
            }
        }
    }
}

private data class NativeAccountActions(val services:NativeServices,val owner:String?,val user:String)
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable private fun NativeLikedSongRow(u:TvUnits,song:JSONObject,initialFocus:FocusRequester?=null,previous:FocusRequester?=null,next:FocusRequester?=null,services:NativeServices,owner:String?,user:String,afterAdd:FocusRequester?,onUnlike:()->Unit){
    var focused by remember{mutableStateOf(false)}
    val interaction=remember{MutableInteractionSource()};val hovered by interaction.collectIsHoveredAsState()
    var actionsOpen by remember(song.str("id")){mutableStateOf(false)}
    var status by remember(song.str("id")){mutableStateOf("")}
    var saving by remember{mutableStateOf(false)}
    val actionFocus=remember{FocusRequester()}
    val scope=rememberCoroutineScope()
    val context=androidx.compose.ui.platform.LocalContext.current
    val revision=NexoV23Top10.revision
    val inTop=remember(revision,song.str("id"),owner,user){owner!=null&&NexoV23Top10.contains(context,owner,user,song)}
    BackHandler(actionsOpen){actionsOpen=false;runCatching{initialFocus?.requestFocus()}}
    var advance by remember{mutableStateOf(false)}
    LaunchedEffect(actionsOpen,advance){withFrameNanos{};if(actionsOpen)runCatching{actionFocus.requestFocus()}else if(advance){runCatching{afterAdd?.requestFocus()};advance=false}}
    val active=focused||actionsOpen
    val zoom by animateFloatAsState(if(active)1.15f else 1f,tween(300,easing=FastOutSlowInEasing),label="likedZoom")
    val opacity by animateFloatAsState(if(active)1f else .58f,tween(300),label="likedOpacity")
    Column(Modifier.fillMaxWidth().padding(u.space(6)).zIndex(if(active)1f else 0f).graphicsLayer{scaleX=zoom;scaleY=zoom;alpha=opacity}.then(if(initialFocus!=null)Modifier.focusRequester(initialFocus)else Modifier).focusProperties{left=previous?:FocusRequester.Cancel;right=next?:FocusRequester.Cancel}.onFocusChanged{focused=it.hasFocus;if(!it.hasFocus){actionsOpen=false;status=""}}.hoverable(interaction).clickable(interactionSource=interaction,indication=null,onClick={actionsOpen=!actionsOpen}),verticalArrangement=Arrangement.spacedBy(u.space(6))){
        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(u.round(16)),contentAlignment=Alignment.Center){NexoLoadingCover(u,safeImage(song.str("capa")));Copy("♥",u,32,700,color=Color(0xFFF20D0F));if(inTop&&!actionsOpen)Box(Modifier.align(Alignment.TopEnd).padding(u.space(12)).background(Color(0xD9202024),u.round(12)).padding(horizontal=u.space(10),vertical=u.space(6))){Copy("Meu Top 10",u,15,600)};if(actionsOpen){Column(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.78f)).padding(horizontal=u.space(19),vertical=u.space(14)),verticalArrangement=Arrangement.Center,horizontalAlignment=Alignment.CenterHorizontally){
            GlassButton(u,"Descurtir",Modifier.fillMaxWidth().height(u.space(48)).focusRequester(actionFocus),enabled=!saving){actionsOpen=false;onUnlike()}
            Spacer(Modifier.height(u.space(16)))
            GlassButton(u,if(inTop)"Retirar Top 10" else "Meu Top 10",Modifier.fillMaxWidth().height(u.space(48)),enabled=!saving&&owner!=null&&user.isNotBlank()){if(owner!=null){if(inTop){NexoV23Top10.remove(context,owner,user,song);status="";actionsOpen=false;advance=true}else{status=NexoV23Top10.add(context,owner,user,song);if(NexoV23Top10.contains(context,owner,user,song)){status="";actionsOpen=false;advance=true}}}}
            if(status.isNotBlank())Copy(status,u,15,500,lines=3,align=androidx.compose.ui.text.style.TextAlign.Center)
        }}}
        Column(Modifier.fillMaxWidth().heightIn(min=u.space(66)).background(glass,u.round(14)).padding(horizontal=u.space(10),vertical=u.space(8)),verticalArrangement=Arrangement.spacedBy(u.space(2))){Copy(song.str("titulo").ifBlank{song.str("musica")},u,20,600,lines=2);Copy(song.str("artista"),u,17,400,lines=1)}
    }
}

@Composable private fun profileEntrance(u:TvUnits,index:Int,leaving:Boolean):Modifier {
    val motion=remember{Animatable(0f)}
    LaunchedEffect(index,leaving){kotlinx.coroutines.delay(index.coerceAtMost(4)*(if(leaving)35L else 65L));motion.animateTo(if(leaving)0f else 1f,tween(if(leaving)220 else 300,easing=FastOutSlowInEasing))}
    return Modifier.graphicsLayer{alpha=motion.value;translationX=(1f-motion.value)*-u.space(30).toPx()}
}

// NEXO_PROFILE_SKELETON_V2

// NEXO_PERFIS_TRANSICAO_P1

// NEXO_HOME_P2_V1

// NEXO_V5_VISUAL

// NEXO_LOCAL_V10_20261202

// NEXO_LOCAL_V11_20261202

// NEXO_LOCAL_V12_20261202

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V15_20261202

// NEXO_LOCAL_V20_20261202

// NEXO_LOCAL_V22_20261202

// NEXO_LOCAL_V23_20261203

// NEXO_LOCAL_V24_20261203

// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V27_20261203

// NEXO_LOCAL_V29_20261203

// NEXO_LOCAL_V31_20261203

// NEXO_POSITIVA_RODADA_11

// NEXO_POSITIVA_RODADA_12

// NEXO_POSITIVA_RODADA_13
