package br.com.nexobrasil.nexoplayer.nativecore

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import org.json.JSONArray
import java.net.URL
import java.net.HttpURLConnection
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class NativeServices(private val api:HouseMixClient,context:Context) {
    private val prefs=context.getSharedPreferences("tv_secure_session",0)
    private val mutex=Mutex()
    private data class V27Rows(val at:Long,val rows:List<JSONObject>)
    private val v27Rows=java.util.concurrent.ConcurrentHashMap<String,V27Rows>()
    private val v27Profiles=java.util.concurrent.ConcurrentHashMap<String,String>()
    private val v27Locks=java.util.concurrent.ConcurrentHashMap<String,Mutex>()
    fun v27CachedRows(key:String):List<JSONObject>?=v27Rows[key]?.rows
    fun v27CachedProfile(owner:String,user:String)=v27Profiles["$owner:$user"].orEmpty()
    private suspend fun v27Memo(key:String,ttl:Long,load:suspend ()->List<JSONObject>):List<JSONObject> = v27Locks.getOrPut(key){Mutex()}.withLock {
        val now=android.os.SystemClock.elapsedRealtime();val cached=v27Rows[key]
        if(cached!=null&&now-cached.at<ttl)return@withLock cached.rows
        val result=load();v27Rows[key]=V27Rows(android.os.SystemClock.elapsedRealtime(),result);result
    }
    private suspend fun v27UserKey():String{val token=access()?:error("Sessão expirada");return JSONObject(String(Base64.decode(token.split('.')[1],Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))).str("sub")}
    private fun v27Invalidate(prefix:String){v27Rows.keys.filter{it.startsWith(prefix)}.forEach{v27Rows.remove(it)}}
    private var session:JSONObject?=null
    private val alias="nexo.tv.session.v1"
    private fun key():SecretKey {
        val ks=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
        return (ks.getKey(alias,null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());generateKey()
        }
    }
    private fun save(s:JSONObject) {
        val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key())
        check(prefs.edit().putString("session",Base64.encodeToString(c.iv+c.doFinal(s.toString().toByteArray()),Base64.NO_WRAP)).commit())
        session=s
    }
    private fun stored():JSONObject?=runCatching{
        val bytes=Base64.decode(prefs.getString("session",null)?:return null,Base64.NO_WRAP)
        val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,bytes.copyOfRange(0,12)))
        JSONObject(String(c.doFinal(bytes.copyOfRange(12,bytes.size))))
    }.getOrNull()
    private suspend fun request(path:List<String>,query:Map<String,String> = emptyMap(),body:JSONObject?=null,method:String=if(body==null)"GET" else "POST",token:String?=null,prefer:String?=null):Any?=withContext(Dispatchers.IO){
        val b=api.origin.buildUpon();path.forEach{b.appendPath(it)};query.forEach{(k,v)->b.appendQueryParameter(k,v)}
        val c=URL(b.build().toString()).openConnection() as HttpURLConnection
        try{
            c.requestMethod=method;c.connectTimeout=8000;c.readTimeout=12000;c.instanceFollowRedirects=false
            c.setRequestProperty("apikey",api.publishableKey);c.setRequestProperty("Authorization","Bearer "+(token?:api.publishableKey));c.setRequestProperty("Accept","application/json")
            if(prefer!=null)c.setRequestProperty("Prefer",prefer)
            if(body!=null){c.doOutput=true;c.setRequestProperty("Content-Type","application/json");c.outputStream.use{it.write(body.toString().toByteArray())}}
            check(c.responseCode in 200..299){"Servidor indisponível (HTTP "+c.responseCode+")."}
            val s=c.inputStream.bufferedReader().use{it.readText()};if(s.isBlank())null else org.json.JSONTokener(s).nextValue()
        }finally{c.disconnect()}
    }
    private suspend fun access():String?=mutex.withLock{
        val s=session?:return@withLock null;val token=s.str("access_token")
        val exp=runCatching{JSONObject(String(Base64.decode(token.split(".")[1],Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))).optLong("exp")}.getOrDefault(0)
        if(exp>System.currentTimeMillis()/1000+90)return@withLock token
        val next=request(listOf("auth","v1","token"),mapOf("grant_type" to "refresh_token"),JSONObject().put("refresh_token",s.str("refresh_token"))) as JSONObject
        next.put("deviceId",s.str("deviceId"))
        s.optJSONObject("housemixListener")?.let { next.put("housemixListener", it) }
        withContext(Dispatchers.IO){save(next)};next.str("access_token")
    }
    suspend fun restore():JSONObject?{
        session=withContext(Dispatchers.IO){stored()}
        return try{if(session==null)null else account()}
        catch(e:Exception){session=null;throw e} // do not expose stale credentials to guest mode
    }
    private suspend fun account():JSONObject{
        val token=access()?:error("Conecte sua conta Google.")
        val user=request(listOf("auth","v1","user"),token=token) as JSONObject
        check(user.str("id").isNotBlank()){"Sessão encerrada."}
        return user
    }
    fun clear(){session=null;v27Rows.clear();v27Profiles.clear();prefs.edit().remove("session").apply()}
    suspend fun logout(){
        val token=access()
        if(token!=null)request(listOf("auth","v1","logout"),query=mapOf("scope" to "local"),body=JSONObject(),token=token)
        clear()
    }
    data class Pair(val code:String,val displayCode:String,val id:String,val secret:String,val expires:String,val ttlMs:Long=900000L)
    suspend fun newPair():Pair{
        val secret=ByteArray(32).also{SecureRandom().nextBytes(it)}.joinToString(""){"%02x".format(it.toInt() and 255)}
        val hash=MessageDigest.getInstance("SHA-256").digest(secret.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)}
        val id=UUID.randomUUID().toString()
        val r=api.function("tv-pair-create",body=JSONObject().put("userSlug",BuildConfig.STATION_SLUG).put("tvSessionId",id).put("proofHash",hash))
        check(r.optBoolean("ok")){"Pareamento: "+r.str("reason").ifBlank{"create_failed"}}
        val code=r.str("code");val display=r.str("displayCode").ifBlank{code}
        check(display.matches(Regex("[0-9]{4}"))&&code.isNotBlank()&&r.optBoolean("devicePairing")){"Resposta de pareamento incompatível."}
        val expiry=java.time.Instant.parse(r.str("expiresAt")).toEpochMilli();val ttl=(expiry-(api.serverNowMs()?:System.currentTimeMillis())).coerceIn(0L,900000L);return Pair(code,display,id,secret,r.str("expiresAt"),ttl)
    }
    suspend fun pollPair(p:Pair):JSONObject?{
        val r=api.function("tv-pair-status",body=JSONObject().put("code",p.code).put("tvSessionId",p.id))
        check(r.optBoolean("ok")){"Código indisponível."};val row=r.optJSONObject("row")
        if(row.str("status")=="expired")error("Código expirado.")
        if(row.str("status")!="claimed")return null
        check(row.str("paired_user_id").isNotBlank()){"Entre com Google no celular."}
        val redeemed=api.function("tv-pair-redeem",body=JSONObject().put("code",p.code).put("tvSessionId",p.id).put("proof",p.secret))
        check(redeemed.optBoolean("ok")&&redeemed.str("token_hash").isNotBlank()){"Resgate não autorizado."}
        val s=request(listOf("auth","v1","verify"),body=JSONObject().put("token_hash",redeemed.str("token_hash")).put("type","magiclink")) as JSONObject
        check(s.str("access_token").isNotBlank()&&s.str("refresh_token").isNotBlank()){"Sessão não autorizada."}
        check(s.optJSONObject("user").str("id")==row.str("paired_user_id")){"Conta diferente da autorizada."}
        if (localListenerVotes && redeemed.str("listener_assertion").isNotBlank()) {
            try {
                val credential = listenerGateway("listeners/pair", JSONObject().put("assertion",redeemed.str("listener_assertion")))
                if (credential.str("token").matches(Regex("[A-Za-z0-9_-]{43}")) &&
                    java.time.Instant.parse(credential.str("expiresAt")).isAfter(java.time.Instant.now())) {
                    s.put("housemixListener", credential)
                }
            } catch (error: kotlinx.coroutines.CancellationException) { throw error }
              catch (_: Exception) { /* Poll credential may be recovered through another pairing. */ }
        }
        withContext(Dispatchers.IO){save(s)}
        return try{account().also{check(it.str("id")==row.str("paired_user_id"))}}catch(e:Exception){clear();throw e}
    }
    suspend fun rpc(name:String,body:JSONObject,auth:Boolean=false):Any?{
        val token=access();if(auth&&token==null)error("Conecte sua conta Google para participar.")
        return request(listOf("rest","v1","rpc",name),body=body,token=token)
    }
    // Bind mutation to the account that initiated the UI action.
    private fun tokenSubject(token:String):String=JSONObject(String(Base64.decode(token.split('.')[1],Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))).str("sub")
    suspend fun rpcForUser(name:String,body:JSONObject,user:String):Any?{
        val token=access()?:error("Conecte sua conta Google para participar.")
        check(user.isNotBlank()&&tokenSubject(token)==user){"Sessão alterada."}
        return request(listOf("rest","v1","rpc",name),body=body,token=token)
    }
    private fun listenerFilter(owner:String,user:String)=mapOf("auth_user_id" to "eq."+user,"radio_user_id" to "eq."+owner)
    suspend fun listenerProfile(owner:String,user:String):JSONObject?{
        val token=access()?:error("Conecte sua conta Google.")
        val rows=request(listOf("rest","v1","player_listener_profiles"),listenerFilter(owner,user)+mapOf("select" to "id,nome,email,avatar_url,sub_profiles,updated_at,cidade,estado,whatsapp,sexo,cpf,data_nascimento,setor,cep","limit" to "1"),token=token) as? JSONArray
        return rows?.optJSONObject(0)
    }
    suspend fun updateListenerProfile(owner:String,user:String,change:(JSONObject?)->JSONObject):JSONObject{
        val token=access()?:error("Conecte sua conta Google.")
        val before=listenerProfile(owner,user)
        val patch=change(before).put("updated_at",java.time.Instant.now().toString())
        val path=listOf("rest","v1","player_listener_profiles")
        val result=if(before==null){
            request(path,body=patch.put("auth_user_id",user).put("radio_user_id",owner),token=token,prefer="return=representation")
        }else{
            request(path,listenerFilter(owner,user)+mapOf("updated_at" to "eq."+before.str("updated_at")),patch,method="PATCH",token=token,prefer="return=representation")
        } as? JSONArray
        return result?.optJSONObject(0)?:error("Perfil alterado em outro dispositivo. Tente novamente.")
    }
    suspend fun polls(owner:String):List<JSONObject>{
        if (localListenerVotes) return listOfNotNull(localListenerPoll(owner))
        val now=java.time.ZonedDateTime.now(brasilia)
        val day=now.toLocalDate().toString();val time=now.format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
        return api.function("public-cenario-data",query=mapOf("uid" to owner,"date" to day,"time" to time)).rows("enquetes").filter{it.str("data_enquete").take(10)==day&&it.str("horario_inicio").take(5)<=time&&it.str("horario_fim").take(5)>=time}
    }
    val localListenerVotes: Boolean
        get() = BuildConfig.STATION_SLUG in BuildConfig.GATEWAY_LISTENER_STATIONS.split(",")

    private suspend fun listenerGateway(path:String, body:JSONObject?=null, token:String?=null):JSONObject =
        withContext(Dispatchers.IO) {
            val prefix=BuildConfig.GATEWAY_ORIGIN + "/housemix-gateway/v1/stations/" + BuildConfig.STATION_SLUG + "/"
            val connection=URL(prefix+path).openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects=false
                connection.useCaches=false
                connection.connectTimeout=2500
                connection.readTimeout=5000
                if(token!=null)connection.setRequestProperty("Authorization","Bearer "+token)
                if(body!=null){
                    connection.requestMethod="POST"
                    connection.doOutput=true
                    connection.setRequestProperty("Content-Type","application/json")
                    connection.outputStream.use{it.write(body.toString().toByteArray(Charsets.UTF_8))}
                }
                check(connection.responseCode in 200..299){"Votação local indisponível (HTTP "+connection.responseCode+")."}
                JSONObject(connection.inputStream.bufferedReader(Charsets.UTF_8).use{reader->
                    val chars=CharArray(16385)
                    var count=0
                    while(count<chars.size){
                        val read=reader.read(chars,count,chars.size-count)
                        if(read<0)break
                        count+=read
                    }
                    check(count<chars.size)
                    String(chars,0,count)
                })
            } finally { connection.disconnect() }
        }

    suspend fun reportHomeAd(campaign:String,event:String,placement:String="home_banner"){
        if(BuildConfig.STATION_SLUG !in BuildConfig.GATEWAY_CAMPAIGN_STATIONS.split(","))return
        val credential=session?.optJSONObject("housemixListener")
        val token=credential.str("token")
        if(!token.matches(Regex("[A-Za-z0-9_-]{43}")))return
        try {
            if(!java.time.Instant.parse(credential.str("expiresAt")).isAfter(java.time.Instant.now()))return
            listenerGateway("campaigns/events",JSONObject().put("campaign",campaign)
                .put("placement",placement).put("event",event)
                .put("bucket",System.currentTimeMillis()/300000L),token)
        }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){}
    }

    suspend fun localListenerPoll(owner:String,kind:String="poll"):JSONObject? {
        require(kind in setOf("poll","battle","quiz"))
        val token=session?.optJSONObject("housemixListener").str("token").takeIf{it.matches(Regex("[A-Za-z0-9_-]{43}"))}
        val response=listenerGateway("listeners/active-"+kind,token=token)
        check(response.str("userId")==owner)
        val poll=response.optJSONObject(kind)?:return null
        val answers=poll.optJSONArray("choices")?:error("Enquete inválida.")
        check(answers.length() in 2..10)
        val row=JSONObject().put("id",poll.str("id")).put("pergunta",poll.str("title"))
            .put("localCounts",poll.optJSONArray("counts")).put("localChoiceCount",answers.length())
            .put("localMyChoice",poll.optInt("myChoice",-1))
        val cover = poll.str("coverHash")
        if (cover.matches(Regex("[a-f0-9]{64}"))) {
            row.put("localCover", "${BuildConfig.GATEWAY_ORIGIN}/housemix-gateway/v1/stations/${BuildConfig.STATION_SLUG}/listeners/active-poll/cover/$cover")
        }
        for(index in 0 until answers.length())row.put("resposta"+(index+1),answers.getString(index))
        if(kind=="battle"){
            check(answers.length()==2)
            val counts=poll.optJSONArray("counts")
            val total=(counts?.optInt(0)?:0).toLong()+(counts?.optInt(1)?:0).toLong()
            for(index in 0..1){
                val field="artista"+(index+1)
                row.put(field+"_musica",answers.getString(index))
                val image=poll.optJSONArray("optionHashes")?.optString(index).orEmpty()
                if(image.matches(Regex("[a-f0-9]{64}")))row.put(field+"_imagem",
                    "${BuildConfig.GATEWAY_ORIGIN}/housemix-gateway/v1/stations/${BuildConfig.STATION_SLUG}/listeners/active-battle/media/$image")
                if(total>0)row.put(field+"_porcentagem",(counts?.optInt(index)?:0)*100.0/total)
            }
        }
        return row
    }

    suspend fun localQuizResult(owner:String,id:String):JSONObject? {
        check(UUID.fromString(id).toString()==id)
        val path="listeners/quiz-results/$id"
        val response=listenerGateway(path)
        check(response.str("userId")==owner)
        val result=response.optJSONObject("result")?:return null
        check(result.str("id")==id)
        val image=result.str("imageHash")
        if(image.matches(Regex("[a-f0-9]{64}")))result.put("image",
            "${BuildConfig.GATEWAY_ORIGIN}/housemix-gateway/v1/stations/${BuildConfig.STATION_SLUG}/$path/media/$image")
        return result
    }

    suspend fun submitLocalListenerVote(id:String, choice:Int, operationId:String, user:String) {
        check(UUID.fromString(id).toString()==id && choice in 0..9)
        check(user.isNotBlank()&&v27UserKey()==user){"Sessão alterada."}
        val credential=session?.optJSONObject("housemixListener")
        val token=credential.str("token")
        check(token.matches(Regex("[A-Za-z0-9_-]{43}")) &&
            java.time.Instant.parse(credential.str("expiresAt")).isAfter(java.time.Instant.now())){"Pareie novamente a conta para votar."}
        val response=listenerGateway("activities/"+id+"/votes",JSONObject().put("choice",choice).put("operationId",operationId),token)
        check(response.str("activityId")==id && response.optInt("choice",-1)==choice)
    }
    suspend fun v25RankingHidden(owner:String):Boolean=rpc("nexo_v25_ranking_hidden",JSONObject().put("p_radio",owner),true)==true
    suspend fun v25SetRankingHidden(owner:String,hidden:Boolean){rpc("nexo_v25_ranking_privacy",JSONObject().put("p_radio",owner).put("p_hidden",hidden),true);v27Invalidate("ranking:$owner:")}
    suspend fun v25Chat(owner:String):List<JSONObject> = v27Memo("chat16:$owner:${v27UserKey()}",3000L){loadChat16(owner)}
    private suspend fun loadChat16(owner:String):List<JSONObject>{
        val a=rpc("nexo_v25_chat_feed",JSONObject().put("p_radio",owner),true) as? JSONArray?:return if(NexoTvParity.enabled)chat(owner) else emptyList()
        val rows=(0 until a.length()).mapNotNull{a.optJSONObject(it)}
        if(NexoTvParity.enabled&&rows.isEmpty())return chat(owner)
        // V28: feed may prefer the generic profile avatar over a real message photo.
        // Match only the immutable message ID, never the display name.
        val unresolved=rows.filter{!v28RealAvatar(it.str("avatar_url"))}
        // Resolve author IDs even when the RPC already supplies a photo.
        val raw=try{v27Memo("chat-avatar-v31:$owner",5000L){try{v31ChatAuthors(owner)}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){chat(owner)}}}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){emptyList()}
        val images=raw.associateBy{it.str("id")}
        return rows.map{row->val rawMessage=images[row.str("id")];val fallback=rawMessage.str("avatar_url");JSONObject(row.toString()).apply{if(!v28RealAvatar(row.str("avatar_url"))&&v28RealAvatar(fallback))put("avatar_url",fallback);put("v31_author_id",rawMessage.str("author_listener_id"))}}
    }
    private suspend fun v31ChatAuthors(owner:String):List<JSONObject>{
        val a=request(listOf("rest","v1","player_chat_messages"),mapOf("select" to "id,avatar_url,author_listener_id","channel_id" to "eq.radio-"+owner.lowercase(),"created_at" to "gte."+java.time.Instant.now().minusSeconds(86400).toString(),"order" to "created_at.desc","limit" to "40"),token=access()) as? JSONArray
        return (0 until (a?.length()?:0)).mapNotNull{a?.optJSONObject(it)}
    }
    private fun v28RealAvatar(url:String)=url.isNotBlank()&&!url.substringBefore('?').endsWith("/avatars/usr-default.png")&&(safeImage(url)!=null||Regex("/avatars/usr-[1-8][.]png").matches(url))
    suspend fun v25ChatAction(owner:String,message:String,action:String,user:String){
        val result=rpcForUser("nexo_v25_chat_action",JSONObject().put("p_radio",owner).put("p_message",message).put("p_action",action),user)
        if(result is JSONObject && result.has("ok"))check(result.optBoolean("ok")){"Ação não registrada."}
        if(result==false)error("Ação não registrada.")
        val key="chat16:$owner:$user"
        // Wait for any older read before invalidating, so it cannot repopulate stale likes.
        v27Locks.getOrPut(key){Mutex()}.withLock{v27Rows.remove(key)}
    }
    suspend fun chat(owner:String):List<JSONObject>{
        val a=request(listOf("rest","v1","player_chat_messages"),mapOf("select" to "id,nome,message,avatar_url,created_at","channel_id" to "eq.radio-"+owner.lowercase(),"created_at" to "gte."+java.time.Instant.now().minusSeconds(86400).toString(),"order" to "created_at.desc","limit" to "40"),token=access()) as? JSONArray
        return (0 until (a?.length()?:0)).mapNotNull{a?.optJSONObject(it)}.reversed()
    }
    suspend fun listAccountLikes(owner:String,user:String):List<JSONObject>{check(v27UserKey()==user){"Sessão alterada."};return v27Memo("likes:$owner:$user",15000L){v27LoadLikes(owner,user)}}
    private suspend fun v27LoadLikes(owner:String,user:String):List<JSONObject>{
        val token=access()?:error("Conecte sua conta Google.")
        val a=request(listOf("rest","v1","music_likes"),mapOf("radio_user_id" to "eq."+owner,"user_id" to "eq."+user,"select" to "id,titulo,musica,artista,capa,created_at","order" to "created_at.desc","limit" to "100"),token=token) as? JSONArray
        return (0 until (a?.length()?:0)).mapNotNull{a?.optJSONObject(it)}
    }
    private fun likeQuery(owner:String,user:String,title:String,artist:String)=mapOf("radio_user_id" to "eq."+owner,"user_id" to "eq."+user,"titulo" to "eq."+title,"artista" to "eq."+artist)
    suspend fun liked(owner:String,user:String,title:String,artist:String):Boolean{
        val token=access()?:return false
        val a=request(listOf("rest","v1","music_likes"),likeQuery(owner,user,title,artist)+mapOf("select" to "id","limit" to "1"),token=token) as? JSONArray
        return (a?.length()?:0)>0
    }
    suspend fun v31SetLike(owner:String,user:String,title:String,artist:String,cover:String,wanted:Boolean):Boolean{
        check(v27UserKey()==user){"Sessão alterada."}
        val token=access()?:error("Conecte sua conta Google para curtir.")
        if(wanted)rpc("save_player_music_like",JSONObject().put("p_radio_user_id",owner).put("p_titulo",title).put("p_artista",artist).put("p_capa",cover.takeIf{it.isNotBlank()}?:JSONObject.NULL),true)
        else request(listOf("rest","v1","music_likes"),likeQuery(owner,user,title,artist),method="DELETE",token=token)
        v27Invalidate("likes:$owner:$user")
        return liked(owner,user,title,artist)
    }
    suspend fun toggleLike(owner:String,user:String,title:String,artist:String,cover:String):Boolean{
        v27Invalidate("likes:$owner:$user")
        val token=access()?:error("Conecte sua conta Google para curtir.")
        if(liked(owner,user,title,artist))request(listOf("rest","v1","music_likes"),likeQuery(owner,user,title,artist),method="DELETE",token=token)
        else rpc("save_player_music_like",JSONObject().put("p_radio_user_id",owner).put("p_titulo",title).put("p_artista",artist).put("p_capa",cover.takeIf{it.isNotBlank()}?:JSONObject.NULL),true)
        v27Invalidate("likes:$owner:$user");return liked(owner,user,title,artist)
    }

    suspend fun hasSavedProduct(owner:String,user:String,link:String):Boolean{
        if(safeImage(link)==null||user.isBlank())return false
        val token=access()?:return false
        val a=request(listOf("rest","v1","nexo_tv_saved_products"),mapOf("radio_user_id" to "eq."+owner,"user_id" to "eq."+user,"link" to "eq."+link,"select" to "link","limit" to "1"),token=token) as? JSONArray
        return (a?.length()?:0)>0
    }
    suspend fun saveProduct(owner:String,media:JSONObject){
        rpc("nexo_save_tv_product",JSONObject().put("p_radio",owner).put("p_link",media.str("link")).put("p_title",media.str("productDescription")).put("p_price",media.str("productPrice")).put("p_image",media.str("productImage").ifBlank{media.str("artistImage")}),true)
    }
    suspend fun historyReward(owner:String,items:List<String>,profile:String=""):Double{
        val value=rpc("nexo_profile_history_reward",JSONObject().put("p_radio",owner).put("p_items",JSONArray(items)).put("p_profile",profile),true)
        return (value as? Number)?.toDouble()?:value?.toString()?.toDoubleOrNull()?:error("Pontuação indisponível")
    }
    suspend fun pointsTotal(owner:String,profile:String=""):Double{
        val v=try{rpc("nexo_profile_points_total",JSONObject().put("p_radio",owner).put("p_profile",profile),true)}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(e:Exception){if(profile.isNotBlank())throw e;rpc("nexo_listener_points_total",JSONObject().put("p_radio",owner),true)}
        val total=(v as? Number)?.toDouble()?:v?.toString()?.toDoubleOrNull()?:error("Pontuação indisponível")
        if(profile.isNotBlank())return total
        // Local V13: replace permanent historical like awards by the current distinct favorites count.
        val token=access()?:error("Sessão expirada")
        var awarded=0.0;var offset=0
        while(true){
            val rows=request(listOf("rest","v1","nexo_listener_point_events"),mapOf("radio_user_id" to "eq."+owner,"event_key" to "like.like:*","select" to "points,event_key","order" to "event_key.asc","limit" to "500","offset" to offset.toString()),token=token) as? JSONArray?:error("Pontuação indisponível")
            for(i in 0 until rows.length())awarded+=rows.optJSONObject(i)?.optDouble("points",0.0)?:0.0
            if(rows.length()<500)break
            offset+=rows.length()
        }
        val current=rpc("get_player_music_like_points",JSONObject().put("p_radio_user_id",owner),true)
        val likes=(current as? Number)?.toDouble()?:current?.toString()?.toDoubleOrNull()?:error("Curtidas indisponíveis")
        return (total-awarded+likes).coerceAtLeast(0.0)
    }
    suspend fun removeAccountLike(owner:String,user:String,id:String){
        v27Invalidate("likes:$owner:$user")
        val token=access()?:error("Sessão expirada")
        request(listOf("rest","v1","music_likes"),mapOf("id" to "eq."+id,"radio_user_id" to "eq."+owner,"user_id" to "eq."+user),method="DELETE",token=token);v27Invalidate("likes:$owner:$user")
    }
    // Reuse the existing public search endpoint; only read, no remote playlist mutation.
    // V33: existing backend contracts, signed session for JWT-protected functions.
    suspend fun v33YoutubePlaylist(id:String):List<JSONObject>{
        val token=access()
        val sessionKey=if(token==null)"public" else JSONObject(String(Base64.decode(token.split('.')[1],Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))).str("sub").ifBlank{error("Sessão inválida")}
        val key="youtube-playlist:$id:$sessionKey"
        return v27Memo(key,300000L){
            val result=request(listOf("functions","v1","youtube-playlist"),body=JSONObject().put("playlistId",id),token=token) as? JSONObject?:error("Playlist indisponível")
            if(result.has("error"))error("Playlist indisponível")
            result.rows("videos").filter{it.str("videoId").matches(Regex("[A-Za-z0-9_-]{11}"))}.ifEmpty{error("Playlist vazia")}
        }
    }
    private suspend fun v33CachedYoutubeClip(artist:String,title:String,token:String):JSONObject?{
        // The cache is account-scoped; no service credentials and no writes to a shared cache.
        return try{
            val user=JSONObject(String(Base64.decode(token.split('.')[1],Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))).str("sub")
            if(user.isBlank())return null
            val rows=request(listOf("rest","v1","music_likes_youtube_cache"),mapOf("user_id" to "eq.$user","artista" to "eq.$artist","titulo" to "eq.$title","select" to "video_id,thumbnail","order" to "created_at.desc","limit" to "1"),token=token) as? JSONArray
            val row=rows?.optJSONObject(0);val id=row.str("video_id")
            if(id.matches(Regex("[A-Za-z0-9_-]{11}")))JSONObject().put("videoId",id).put("title",artist+" "+title).put("thumbnail",row.str("thumbnail"))else null
        }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){null}
    }
    suspend fun v30FindAlternateClip(artist:String,title:String,excluded:Set<String>):String?{
        if(artist.isBlank()||title.isBlank())return null
        fun normal(value:String)=java.text.Normalizer.normalize(value,java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").lowercase(java.util.Locale.ROOT).replace(Regex("[^a-z0-9]+")," ").trim()
        fun words(value:String)=normal(value).split(" ").filter{it.isNotBlank()}.toSet()
        val required=words(artist)+words(title)
        if(required.isEmpty())return null
        val queries=listOf("$artist $title clipe", "$title $artist ao vivo", "$artist $title acústico")
        val token=access()?:return null
        if(excluded.isEmpty())v33CachedYoutubeClip(artist,title,token)?.let{return it.str("videoId")}
        val result=try{request(listOf("functions","v1","youtube-search"),body=JSONObject().put("queries",JSONArray(queries)),token=token) as? JSONObject?:return null}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){return null}
        return result.rows("results").firstOrNull{row->
            val candidate=row.str("videoId");val label=words(row.str("title"))
            candidate.matches(Regex("[A-Za-z0-9_-]{11}"))&&candidate !in excluded&&label.containsAll(required)
        }?.str("videoId")
    }
    suspend fun v23FindClip(artist:String,title:String):JSONObject?{
        val q=(artist+" "+title).trim();if(q.isBlank())return null
        val token=access()?:error("Sessão expirada")
        v33CachedYoutubeClip(artist,title,token)?.let{return it}
        val result=request(listOf("functions","v1","youtube-search"),body=JSONObject().put("queries",JSONArray(listOf(q))),token=token) as? JSONObject?:return null
        return result.rows("results").firstOrNull{it.str("videoId").matches(Regex("[A-Za-z0-9_-]{11}"))}
    }
    private suspend fun v24Token(user:String):String{val token=access()?:error("Sessão expirada");val payload=JSONObject(String(android.util.Base64.decode(token.split('.')[1],android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING)));check(payload.str("sub")==user){"Sessão alterada."};return token}
    suspend fun v24Top10List(owner:String,user:String):List<JSONObject>{val token=v24Token(user);val rows=request(listOf("rest","v1","rpc","nexo_v24_top10_list"),body=JSONObject().put("p_radio",owner),token=token) as? JSONArray?:error("Top 10 indisponível");return (0 until rows.length()).mapNotNull{rows.optJSONObject(it)}}
    suspend fun v24Top10Mutate(owner:String,user:String,action:String,song:JSONObject):List<JSONObject>{val token=v24Token(user);val rows=request(listOf("rest","v1","rpc","nexo_v24_top10_mutate"),body=JSONObject().put("p_radio",owner).put("p_action",action).put("p_song",song),token=token) as? JSONArray?:error("Top 10 indisponível");return (0 until rows.length()).mapNotNull{rows.optJSONObject(it)}}
    suspend fun v23RankingEnabled(owner:String):Boolean=rpc("nexo_v23_ranking_enabled",JSONObject().put("p_radio",owner),true)==true
    suspend fun v23RankingOptIn(owner:String,enabled:Boolean){rpc("nexo_v23_ranking_opt_in",JSONObject().put("p_radio",owner).put("p_enabled",enabled),true)}
    suspend fun v23Ranking(owner:String):List<JSONObject> = v27Memo("ranking:$owner:${v27UserKey()}",20000L){v27LoadRanking(owner)}
    private suspend fun v27LoadRanking(owner:String):List<JSONObject>{
        val rows=rpc("nexo_v25_listener_ranking",JSONObject().put("p_radio",owner),true) as? JSONArray?:return emptyList()
        return (0 until rows.length()).mapNotNull{rows.optJSONObject(it)}
    }
    suspend fun v23SendFriend(owner:String,user:String,other:String){
        val own=friendProfileId(owner,user);check(own.isNotBlank()&&own!=other){"Perfil indisponível."}
        val token=access()?:error("Sessão expirada")
        if(friends(owner,own).any{it.str("requester_id")==other||it.str("recipient_id")==other})return
        val body=JSONObject().put("radio_user_id",owner).put("requester_id",own).put("recipient_id",other)
        request(listOf("rest","v1","player_listener_friendships"),body=body,token=token);v27Invalidate("friends:$owner:")
    }
    suspend fun friendProfileId(owner:String,user:String):String{
        check(v27UserKey()==user){"Sessão alterada."};v27CachedProfile(owner,user).takeIf{it.isNotBlank()}?.let{return it}
        val token=access()?:error("Sessão expirada")
        val rows=request(listOf("rest","v1","player_listener_profiles"),listenerFilter(owner,user)+mapOf("select" to "id","limit" to "1"),token=token) as? JSONArray
        return rows?.optJSONObject(0).str("id").also{if(it.isNotBlank())v27Profiles["$owner:$user"]=it}
    }
    suspend fun friends(owner:String,profile:String):List<JSONObject> = v27Memo("friends:$owner:$profile",10000L){v27LoadFriends(owner,profile)}
    private suspend fun v27LoadFriends(owner:String,profile:String):List<JSONObject>{
        val token=access()?:error("Sessão expirada")
        val a=request(listOf("rest","v1","player_listener_friendships"),mapOf("radio_user_id" to "eq."+owner,"or" to "(requester_id.eq."+profile+",recipient_id.eq."+profile+")","select" to "id,requester_id,recipient_id,requester_name,recipient_name,status","limit" to "100"),token=token) as? JSONArray
        return (0 until (a?.length()?:0)).mapNotNull{a?.optJSONObject(it)}
    }
    suspend fun changeFriend(owner:String,id:String,accept:Boolean){
        val token=access()?:error("Sessão expirada")
        val changed=request(listOf("rest","v1","player_listener_friendships"),mapOf("id" to "eq."+id,"radio_user_id" to "eq."+owner),if(accept)JSONObject().put("status","accepted")else null,method=if(accept)"PATCH" else "DELETE",token=token,prefer="return=representation") as? JSONArray
        check((changed?.length()?:0)>0){"Solicitação não confirmada pelo servidor."};v27Invalidate("friends:$owner:")
    }
    suspend fun nudge(owner:String,from:String,to:String){
        val token=access()?:error("Sessão expirada")
        request(listOf("rest","v1","nexo_listener_nudges"),body=JSONObject().put("radio_user_id",owner).put("sender_id",from).put("recipient_id",to).put("kind","shake"),token=token)
    }
    suspend fun receivedNudges(owner:String,profile:String):List<JSONObject>{
        val token=access()?:error("Sessão expirada")
        val a=request(listOf("rest","v1","nexo_listener_nudges"),mapOf("radio_user_id" to "eq."+owner,"recipient_id" to "eq."+profile,"seen" to "eq.false","select" to "id,sender_id,kind","limit" to "30"),token=token) as? JSONArray
        return (0 until (a?.length()?:0)).mapNotNull{a?.optJSONObject(it)}
    }
    suspend fun markNudge(owner:String,id:String){
        val token=access()?:error("Sessão expirada")
        request(listOf("rest","v1","nexo_listener_nudges"),mapOf("id" to "eq."+id,"radio_user_id" to "eq."+owner),JSONObject().put("seen",true),method="PATCH",token=token)
    }
}

// NEXO_LOCAL_V13_20261202

// NEXO_LOCAL_V18_20261202

// NEXO_LOCAL_V22_20261202

// NEXO_LOCAL_V23_20261203

// NEXO_LOCAL_V24_20261203

// NEXO_LOCAL_V25_20261203

// NEXO_LOCAL_V27_20261203

// NEXO_LOCAL_V28_20261203

// NEXO_LOCAL_V30_20261203

// NEXO_LOCAL_V31_20261203

// NEXO_LOCAL_V33_20261203

// NEXO_POSITIVA_RODADA_10B

// NEXO_POSITIVA_RODADA_15
