package br.com.nexobrasil.nexoplayer.nativecore

import androidx.compose.runtime.*
import androidx.compose.animation.core.*
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.background
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable internal fun NativeFriends(u:TvUnits,services:NativeServices,owner:String?,user:String){
    if(owner.isNullOrBlank()||user.isBlank()){Copy("Complete seu cadastro no celular para adicionar amigos.",u,24);return}
    // Resolve the actual listener UUID for this authenticated account/radio, not a cached profile or auth UUID.
    var profile by remember(owner,user){mutableStateOf(services.v27CachedProfile(owner,user))}
    var rows by remember(owner,user){mutableStateOf(services.v27CachedRows("friends:$owner:$profile")?:emptyList())}
    var nudges by remember(owner,user){mutableStateOf<List<JSONObject>>(emptyList())}
    var loading by remember(owner,user){mutableStateOf(rows.isEmpty())}
    var message by remember(owner,user){mutableStateOf("")}
    var busy by remember(owner,user){mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    suspend fun refresh(resolve:Boolean=false){
        if(resolve||profile.isBlank())profile=services.friendProfileId(owner,user)
        if(profile.isBlank()){rows=emptyList();nudges=emptyList();message="Complete seu cadastro no celular para adicionar amigos.";return}
        rows=services.friends(owner,profile).sortedBy{row->if(row.str("status")=="pending"&&row.str("recipient_id")==profile)0 else if(row.str("status")=="pending")1 else 2}
        try{nudges=services.receivedNudges(owner,profile)}catch(e:CancellationException){throw e}catch(_:Exception){/* An unavailable nudge must not hide friendships. */}
    }
    LaunchedEffect(owner,user){
        while(true){
            if(!busy){try{refresh(resolve=profile.isBlank());if(profile.isNotBlank()&&message=="Não foi possível carregar os amigos.")message=""}catch(e:CancellationException){throw e}catch(_:Exception){message="Não foi possível carregar os amigos."}finally{loading=false}}
            delay(10000L)
        }
    }
    fun act(action:suspend ()->Unit,success:String){if(busy||profile.isBlank())return;busy=true;scope.launch{try{action();refresh();message=success}catch(e:CancellationException){throw e}catch(_:Exception){message="Não foi possível concluir. Tente novamente."}finally{busy=false}}}
    if(loading&&rows.isEmpty())NexoFriendsSkeleton(u)else if(rows.isEmpty()&&profile.isNotBlank())Copy("Nenhum amigo ou solicitação de amizade.",u,24)
    val incomingCount=rows.count{it.str("status")=="pending"&&it.str("recipient_id")==profile}
    if(incomingCount>0)Copy("Solicitações de amizade ($incomingCount)",u,26,600)
    rows.forEachIndexed{index,row->key(row.str("id")){
        val motion=remember{Animatable(0f)};LaunchedEffect(Unit){delay(index.coerceAtMost(8)*65L);motion.animateTo(1f,tween(360,easing=FastOutSlowInEasing))}
        val incoming=row.str("recipient_id")==profile
        val other=if(incoming)row.str("requester_id")else row.str("recipient_id")
        val name=if(incoming)row.str("requester_name")else row.str("recipient_name")
        val accepted=row.str("status")=="accepted"
        Row(Modifier.fillMaxWidth().graphicsLayer{alpha=motion.value;translationY=(1f-motion.value)*u.space(18).toPx()}.background(glass,u.round(12)).padding(u.space(14)),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(u.space(12))){
            val avatar=services.v27CachedRows("ranking:$owner:$user")?.firstOrNull{it.str("profile_id")==other}.str("avatar_url")
            NativeAvatarImage(nativeProfileAvatar(avatar),Modifier.size(u.space(52)).clip(CircleShape))
            Column(Modifier.weight(1f)){Copy(name.ifBlank{"Ouvinte"},u,24,600);Copy(if(accepted)"Amigo" else if(incoming)"Solicitação recebida" else "Aguardando aceitação",u,18)}
            if(accepted)GlassButton(u,"Chamar atenção",Modifier.height(u.space(46)),enabled=!busy){act({services.nudge(owner,profile,other)},"Atenção enviada!")}
            if(!accepted&&incoming)GlassButton(u,"Aceitar",Modifier.height(u.space(46)),enabled=!busy){act({services.changeFriend(owner,row.str("id"),true)},"Amizade aceita.")}
            GlassButton(u,if(accepted)"Desfazer" else if(incoming)"Recusar" else "Cancelar",Modifier.height(u.space(46)),enabled=!busy){act({services.changeFriend(owner,row.str("id"),false)},"Amizade ou solicitação removida.")}
        }
    }}
    nudges.forEach{event->val friend=rows.firstOrNull{it.str("requester_id")==event.str("sender_id")||it.str("recipient_id")==event.str("sender_id")};val name=if(friend?.str("requester_id")==event.str("sender_id"))friend.str("requester_name")else friend.str("recipient_name")
        Row(Modifier.fillMaxWidth().background(glass,u.round(12)).padding(u.space(12)),verticalAlignment=Alignment.CenterVertically){Copy((name.ifBlank{"Um amigo"})+" chamou sua atenção!",u,23,500,Modifier.weight(1f));GlassButton(u,"Visto",Modifier.height(u.space(46)),enabled=!busy){act({services.markNudge(owner,event.str("id"))},"Interação lida.")}}
    }
    if(message.isNotBlank())Copy(message,u,20)
}
// NEXO_LOCAL_V22_20261202

// NEXO_LOCAL_V27_20261203
