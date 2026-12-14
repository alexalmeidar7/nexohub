package br.com.nexobrasil.nexoplayer.nativecore

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.RectF
import android.media.FaceDetector
import android.util.LruCache
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.unit.IntSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.*

/** Local, bounded, predecoded background cache. No face identification or upload. */
internal object R19SmartBackground {
    private const val W=1280
    private const val H=720
    private val cache=object:LruCache<String,Bitmap>(24*1024*1024){override fun sizeOf(key:String,value:Bitmap)=value.allocationByteCount}
    private fun key(url:String,top:Boolean,allowCrop:Boolean)="r26:$top:$allowCrop:$url"
    suspend fun load(context:Context,url:String,top:Boolean,allowCrop:Boolean=false):Bitmap? {
        cache.get(key(url,top,allowCrop))?.let{return it}
        val result=coil.Coil.imageLoader(context).execute(coil.request.ImageRequest.Builder(context).data(url).size(1920,1080).scale(coil.size.Scale.FIT).allowHardware(false).build()) as? coil.request.SuccessResult ?: return null
        val source=(result.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap ?: return null
        return prepare(url,source,top,allowCrop)
    }
    suspend fun prepare(url:String,source:Bitmap,top:Boolean,allowCrop:Boolean=false):Bitmap?=withContext(Dispatchers.Default){
        val nativeWide=R20BackgroundPolicy.wide(source.width,source.height)
        val safePortraitCrop=allowCrop&&R26Rules.canTryArtistCrop(source.width,source.height)
        if(!nativeWide&&!safePortraitCrop){android.util.Log.i("NexoBackground","rejected geometry "+source.width+"x"+source.height);return@withContext null}
        cache.get(key(url,top,allowCrop))?.let{return@withContext it}
        val sw=source.width.toFloat();val sh=source.height.toFloat()
        val faces=runCatching{
            val factor=min(1f,640f/max(sw,sh));val dw=((sw*factor).toInt().coerceAtLeast(2)/2)*2;val dh=(sh*factor).toInt().coerceAtLeast(2)
            val scaled=Bitmap.createScaledBitmap(source,dw,dh,true);val rgb=scaled.copy(Bitmap.Config.RGB_565,false) ?: run { if(scaled!==source)scaled.recycle(); return@runCatching emptyList<RectF>() }
            try{
                val detected=arrayOfNulls<FaceDetector.Face>(16);val count=FaceDetector(dw,dh,detected.size).findFaces(rgb,detected)
                (0 until count).mapNotNull{i->detected[i]?.takeIf{it.confidence()>=.35f}?.let{face->
                    val p=PointF();face.getMidPoint(p);val e=face.eyesDistance()
                    RectF((p.x-e*1.35f)*sw/dw,(p.y-e*1.65f)*sh/dh,(p.x+e*1.35f)*sw/dw,(p.y+e*2.0f)*sh/dh)
                }}
            }finally{rgb.recycle();if(scaled!==source)scaled.recycle()}
        }.getOrDefault(emptyList())
        val union=faces.firstOrNull()?.let{RectF(it).apply{faces.drop(1).forEach{union(it)}}}
        val cover=max(W/sw,H/sh);val cw=sw*cover;val ch=sh*cover
        // Keep detected faces inside a central safe region, clear of top chrome.
        val safe=RectF(if(top) W*.29f else W*.09f,H*.17f,W*.91f,H*.70f)
        val leftMin=if(union!=null)max(W-cw,safe.left-union.left*cover) else W-cw
        val leftMax=if(union!=null)min(0f,safe.right-union.right*cover) else 0f
        val topMin=if(union!=null)max(H-ch,safe.top-union.top*cover) else H-ch
        val topMax=if(union!=null)min(0f,safe.bottom-union.bottom*cover) else 0f
        val canCrop=leftMin<=leftMax&&topMin<=topMax&&union!=null
        // The old square/blur presentation is never used. A verified artist portrait may
        // be reframed into an actual full-bleed 16:9 bitmap only when all detected faces fit.
        val cropY=if(!nativeWide){
            if(union==null){android.util.Log.i("NexoBackground","artist crop rejected: no faces");return@withContext null}
            R26Rules.cropOffset(sh,H/cover,union.top,union.bottom)?.let{-it*cover} ?: run{android.util.Log.i("NexoBackground","artist crop rejected: faces do not fit");return@withContext null}
        }else null
        val bitmap=Bitmap.createBitmap(W,H,Bitmap.Config.ARGB_8888);val canvas=AndroidCanvas(bitmap)
        val paint=Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawColor(android.graphics.Color.BLACK)
        if(cropY!=null){
            val x=(W-cw)/2;canvas.drawBitmap(source,null,RectF(x,cropY,x+cw,cropY+ch),paint)
            android.util.Log.i("NexoBackground","verified artist reframed full-bleed 16:9 "+source.width+"x"+source.height)
        }else if(canCrop){
            val x=((W-cw)/2).coerceIn(leftMin,leftMax);val y=((H-ch)/2).coerceIn(topMin,topMax)
            canvas.drawBitmap(source,null,RectF(x,y,x+cw,y+ch),paint)
        }else{
            // Only full-bleed landscape crops; never square art over a blurred copy.
            val x=(W-cw)/2;val y=(H-ch)/2
            canvas.drawBitmap(source,null,RectF(x,y,x+cw,y+ch),paint)
        }
        if(top){paint.shader=android.graphics.LinearGradient(0f,0f,W.toFloat(),0f,intArrayOf(0x00000000,0x33000000,0xFF000000.toInt()),floatArrayOf(0f,.12f,.52f),android.graphics.Shader.TileMode.CLAMP);paint.xfermode=android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.DST_IN);canvas.drawRect(0f,0f,W.toFloat(),H.toFloat(),paint)}
        cache.put(key(url,top,allowCrop),bitmap);bitmap
    }
}

@Composable internal fun R19ArtistLayer(bitmap:Bitmap?,progress:Float,wipe:Boolean,accent:Color){
    val image=remember(bitmap){bitmap?.asImageBitmap()}?:return
    val p=progress.coerceIn(0f,1f)
    if(p<=0f)return
    Canvas(Modifier.fillMaxSize()){
        val dims=IntSize(size.width.toInt().coerceAtLeast(1),size.height.toInt().coerceAtLeast(1))
        fun render(opacity:Float){drawImage(image,dstSize=dims,alpha=opacity);drawRect(Brush.horizontalGradient(listOf(Color.Black.copy(alpha=.60f*opacity),Color.Black.copy(alpha=.30f*opacity))))}
        if(!wipe||p>=.9999f){render(p);return@Canvas}
        val w=size.width;val h=size.height
        if(w<=0f||h<=0f)return@Canvas
        // A continuous diagonal alpha mask, not a crossfade or a stack of clipped strips.
        // Top and bottom of the mask travel together; full frames stay decoded beneath it.
        val skew=w*.24f;val feather=w*.20f;val edge=-skew-feather+(w+skew+2*feather)*p
        val slope=skew/h;val normal=1f+slope*slope
        val start=Offset(edge-feather,h);val end=start+Offset(feather/normal,feather*slope/normal)
        val canvas=drawContext.canvas
        canvas.saveLayer(androidx.compose.ui.geometry.Rect(0f,0f,w,h),androidx.compose.ui.graphics.Paint())
        try{
            render(1f)
            drawRect(Brush.linearGradient(listOf(Color.White,Color.Transparent),start=start,end=end),blendMode=androidx.compose.ui.graphics.BlendMode.DstIn)
        }finally{canvas.restore()}
        // A visible soft coloured sweep follows the mask; it vanishes at both endpoints.
        val strength=(kotlin.math.sin(p*kotlin.math.PI.toFloat())*.46f).coerceIn(0f,.46f)
        drawRect(Brush.linearGradient(0f to Color.Transparent,.38f to accent.copy(alpha=strength*.40f),.60f to accent.copy(alpha=strength),.78f to accent.copy(alpha=strength*.24f),1f to Color.Transparent,start=start,end=end))
    }
}
