package br.com.nexobrasil.nexoplayer.nativecore

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Log
import android.util.LruCache
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/** Cache of already prepared 16:9 images, scoped by station/owner/listener. No change to the resolver. */
internal object R29TopBackgrounds {
    private data class Entry(val created:Long,val photo:R24ResolvedPhoto,val approvalKey:String)
    private val locks=Array(32){Mutex()}
    private val diskLock=Mutex()
    private data class PendingWrite(val context:Context,val key:String,val entry:Entry)
    private val diskWrites=Channel<PendingWrite>(capacity=2,onBufferOverflow=BufferOverflow.DROP_OLDEST)
    private val diskScope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    init { diskScope.launch { for(write in diskWrites) {
        try { saveDisk(write.context,write.key,write.entry) }
        catch(e:CancellationException){throw e}
        catch(e:Exception){Log.w("NexoBackground","Disk cache maintenance failed",e)}
    } } }
    private val memory=object:LruCache<String,Entry>(16*1024*1024){override fun sizeOf(key:String,value:Entry)=value.photo.bitmap.allocationByteCount}
    private fun digest(value:String)=MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it.toInt() and 255)}
    private fun approvalKey(approved:List<NexoBackgroundImage>)=digest(approved.map{it.candidateKey()}.sorted().joinToString("\u001f"))
    private fun valid(entry:Entry,artist:String,approved:List<NexoBackgroundImage>):Boolean {
        val photo=entry.photo.source
        if(!R29BackgroundRules.validAge(System.currentTimeMillis(),entry.created)||!R20BackgroundPolicy.allowed(artist,photo.url)||!photo.url.startsWith("https://"))return false
        // A newly supplied authoritative candidate list should take priority over the cached fallback.
        return approved.isEmpty()||entry.approvalKey==approvalKey(approved)||R20BackgroundPolicy.isOverride(photo.url)||approved.any{it.candidateKey()==photo.candidateKey()}
    }
    private fun dir(context:Context)=File(context.cacheDir,"r29-top-backgrounds").apply{mkdirs()}
    private fun loadDisk(context:Context,key:String,artist:String,approved:List<NexoBackgroundImage>):Entry? {
        val root=dir(context);val json=File(root,"$key.json");val png=File(root,"$key.png")
        return runCatching {
            if(!json.isFile||!png.isFile)return null
            val meta=JSONObject(json.readText());val created=meta.optLong("created",0)
            if(!R29BackgroundRules.validAge(System.currentTimeMillis(),created))return null
            val source=NexoBackgroundImage(meta.str("url"),meta.str("credit"),meta.optBoolean("portrait",false))
            if(!R20BackgroundPolicy.allowed(artist,source.url)||!source.url.startsWith("https://"))return null
            val opts=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeFile(png.path,opts)
            if(opts.outWidth!=1280||opts.outHeight!=720)return null
            val bitmap=BitmapFactory.decodeFile(png.path)?:return null
            Entry(created,R24ResolvedPhoto(source,bitmap),meta.str("approvalKey")).takeIf{valid(it,artist,approved)}?.also{val now=System.currentTimeMillis();json.setLastModified(now);png.setLastModified(now)}
        }.getOrNull()
    }
    private suspend fun read(context:Context,key:String,artist:String,approved:List<NexoBackgroundImage>):Entry? {
        memory.get(key)?.takeIf{valid(it,artist,approved)}?.let{return it}
        return withContext(Dispatchers.IO){diskLock.withLock{loadDisk(context,key,artist,approved)}}?.also{memory.put(key,it)}
    }
    private fun save(context:Context,key:String,entry:Entry){
        memory.put(key,entry)
        diskWrites.trySend(PendingWrite(context.applicationContext,key,entry))
    }
    private suspend fun saveDisk(context:Context,key:String,entry:Entry){
        withContext(Dispatchers.IO){
            val root=dir(context)
            val temp=File(root,"$key.${java.util.UUID.randomUUID()}.tmp")
            // Compression is deliberately outside the read lock.
            try {
                if(!temp.outputStream().use{entry.photo.bitmap.compress(Bitmap.CompressFormat.PNG,100,it)})return@withContext
                diskLock.withLock{
            val png=File(root,"$key.png");val json=File(root,"$key.json")
            val metadata=File(root,"$key.meta.tmp")
            try{
                    metadata.writeText(JSONObject().put("created",entry.created).put("url",entry.photo.source.url).put("credit",entry.photo.source.credit).put("portrait",entry.photo.source.verifiedArtistPortrait).put("approvalKey",entry.approvalKey).toString())
                    // Files are private to the app. Publish metadata last; incomplete entries are ignored.
                    json.delete();png.delete()
                    if(temp.renameTo(png)&&metadata.renameTo(json)){
                        val files=root.listFiles()?.filter{it.isFile}.orEmpty();var bytes=files.sumOf{it.length()}
                        for(old in files.filter{it.extension=="json"}.sortedBy{it.lastModified()}){
                            if(bytes<=R29BackgroundRules.MAX_DISK_BYTES)break
                            val image=File(root,old.nameWithoutExtension+".png")
                            val size=old.length()+image.length();old.delete();image.delete();bytes-=size
                        }
                    }
            }catch(e:Exception){Log.w("NexoBackground","R29 disk cache write failed",e)}finally{metadata.delete()}
            Unit
                }
            }finally{temp.delete()}
        }
    }
    suspend fun load(context:Context,owner:String,user:String,artist:String,approved:List<NexoBackgroundImage>,top:Boolean):R24ResolvedPhoto? {
        if(owner.isBlank()||user.isBlank()||R24Rules.artistKey(artist).isBlank())return null
        val scope=R29BackgroundRules.scopeKey(BuildConfig.STATION_SLUG,owner,user,artist)
        val base=digest(scope);val key=base+"-"+R29BackgroundRules.variant(top)
        val lock=locks[(base.hashCode() and Int.MAX_VALUE)%locks.size]
        return lock.withLock {
            read(context,key,artist,approved)?.let{return@withLock it.photo}
            // Reuse the verified source of the other presentation, without another discovery request.
            val other=read(context,base+"-"+R29BackgroundRules.variant(!top),artist,approved)
            val photo=try{
                other?.let{R24SmartBackground.decode(context,artist,it.photo.source,top)}?:R24SmartBackground.first(context,artist,approved,top)
            }catch(e:CancellationException){throw e}catch(e:Exception){Log.w("NexoBackground","R29 prefetch/resolve failed",e);null}
            if(photo!=null)save(context,key,Entry(System.currentTimeMillis(),photo,approvalKey(approved)))
            photo
        }
    }
    suspend fun warm(context:Context,owner:String,user:String,artists:List<String>,approved:Map<String,List<NexoBackgroundImage>>):Unit=supervisorScope {
        val ordered=R29BackgroundRules.orderedArtists(artists)
        val first=ordered.firstOrNull()?:return@supervisorScope
        // First card starts immediately. Two limited workers warm the rest without blocking splash.
        // A single background worker gives the first Home image a head start.
        load(context,owner,user,first,approved[first].orEmpty(),false)
        load(context,owner,user,first,approved[first].orEmpty(),true)
        for(name in ordered.drop(1)){
            kotlinx.coroutines.delay(120L)
            load(context,owner,user,name,approved[name].orEmpty(),true)
        }
        Unit
    }
}
