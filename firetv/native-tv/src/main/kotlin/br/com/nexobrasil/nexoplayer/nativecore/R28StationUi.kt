package br.com.nexobrasil.nexoplayer.nativecore
import androidx.compose.ui.graphics.Color
import org.json.JSONObject
import org.json.JSONArray
internal fun r28BadgeInk():Color=if(R28Rules.blackBadge(BuildConfig.STATION_SLUG))Color.Black else Color.White
internal fun r28IsDeezerPortrait(url:String):Boolean = runCatching{val u=android.net.Uri.parse(url);u.scheme=="https"&&R28Rules.deezerHost(u.host.orEmpty())}.getOrDefault(false)
// Fail closed: no channel without explicit owner and active flag. Public API returns these fields.
internal fun r28ScopedPayload(payload:JSONObject):JSONObject {
    val owner=payload.optString("userId","")
    val channels=payload.optJSONArray("channels")
    val safe=JSONArray()
    if(channels!=null)for(i in 0 until channels.length()){
        val row=channels.optJSONObject(i)?:continue
        if(R28Rules.ownedActive(owner,row.optString("user_id",""),row.optBoolean("active",false)))safe.put(row)
    }
    return JSONObject(payload.toString()).put("channels",safe)
}
