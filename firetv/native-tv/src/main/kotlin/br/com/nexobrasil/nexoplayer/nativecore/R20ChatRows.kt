package br.com.nexobrasil.nexoplayer.nativecore

import org.json.JSONObject

internal data class NativeChatRow(val key:String,val media:JSONObject,val ad:Boolean)
internal fun nativeChatRows(messages:List<JSONObject>,ads:List<JSONObject>):List<NativeChatRow> = buildList{
    messages.forEachIndexed{index,m->val key=m.str("id").ifBlank{"message-$index"};add(NativeChatRow("message:$key",m,false));val ordinal=m.optInt("ordinal",index+1).coerceAtLeast(1);if(ordinal%7==0&&ads.isNotEmpty()){val a=ads[(ordinal/7-1)%ads.size];add(NativeChatRow("ad:$key",a,true))}}
}

