package br.com.nexobrasil.nexoplayer.nativecore

import org.json.JSONArray
import org.json.JSONObject

private val scheduleId = Regex("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
private val scheduleTime = Regex("(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?")
private val scheduleDate = Regex("\\d{4}-\\d{2}-\\d{2}")
private val scheduleDays = setOf("Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo")

internal fun applyGatewaySchedule(payload: JSONObject, slug: String, schedule: JSONObject): Boolean {
    val owner = payload.optString("userId")
    if (!scheduleId.matches(owner) || schedule.optString("slug") != slug ||
        schedule.optString("userId") != owner || schedule.optString("epoch").toLongOrNull()?.let { it > 0 } != true ||
        schedule.optString("cursor").toLongOrNull()?.let { it >= 0 } != true) return false
    val incoming = schedule.optJSONArray("programs") ?: return false
    if (incoming.length() > 500) return false
    val metadata = mutableMapOf<String, JSONObject>()
    val previous = payload.optJSONArray("programas") ?: JSONArray()
    for (index in 0 until previous.length()) {
        val row = previous.optJSONObject(index) ?: continue
        metadata[row.optString("id")] = row
    }
    val programs = JSONArray()
    val ids = mutableSetOf<String>()
    for (index in 0 until incoming.length()) {
        val row = incoming.optJSONObject(index) ?: return false
        val id = row.opt("id") as? String ?: return false
        val name = row.opt("nome") as? String ?: return false
        val from = row.opt("horario_inicio") as? String ?: return false
        val to = row.opt("horario_fim") as? String ?: return false
        val days = row.optJSONArray("dias_semana") ?: return false
        val variable = row.opt("variavel") as? Boolean ?: return false
        val date = row.opt("data_variavel")
        if (!scheduleId.matches(id) || !ids.add(id) || name.isBlank() || name.length > 160 ||
            !scheduleTime.matches(from) || !scheduleTime.matches(to) || days.length() !in 1..7 ||
            (0 until days.length()).any { days.optString(it) !in scheduleDays } ||
            (variable && (date !is String || !scheduleDate.matches(date)))) return false
        val info = metadata[id]?.let { JSONObject(it.toString()) } ?: JSONObject()
        programs.put(info.put("id", id).put("nome", name).put("horario_inicio", from).put("horario_fim", to)
            .put("dias_semana", days).put("variavel", variable).put("data_variavel", if (variable) date else JSONObject.NULL)
            .put("ativo", true))
    }
    payload.put("programas", programs)
    payload.remove("currentProgram")
    return true
}
