import { randomUUID } from "node:crypto";
import { appendCommercialRevision } from "./commercial-routes.mjs";

// The station packages made before 1.0.123 did not carry the player channels. These are the public stream
// addresses already kept in src/data/supabase_local_db.json, used only once and only when the station has no
// channel at all; from then on the "Módulo player" screen is the source.
const live = (id, name, type, url, numero_canal, extra = {}) => ({ id, name, type, url, numero_canal, active: true, catalog_name: "",
  is_hd: type === "video_live", is_stereo: type === "audio_live", classificacao_etaria: "L", horario_inicio: "", horario_fim: "",
  descricao: "", estudio: "", cover_url: "", background_url: "", logo_url: "", ...extra });
export const knownChannels = Object.freeze({
  "d17e65af-e407-466f-9b60-b55c43399513": [
    live("01ab620d-2132-4f65-bf96-2dfa9ee40fee", "Positiva FM - Áudio", "audio_live", "https://radio.saopaulo01.com.br:10895/stream", "991-1"),
    live("63d808c1-f51f-4e81-9fc1-fd075a6f6445", "Positiva FM - Vídeo", "video_live",
      "https://video04.logicahost.com.br/radiopositivafm/radiopositivafm/playlist.m3u8", "991-2"),
    live("2259dd63-ca92-4887-b2b0-1915925b51a2", "Primeira Hora Positiva", "catalog",
      "https://youtube.com/playlist?list=PL8q7JnTfy-GVb11iaNE1nQkriHf1S-Wwm", "991-3",
      { catalog_name: "Primeira Hora Positiva", is_hd: true, is_stereo: true, classificacao_etaria: "AL", horario_inicio: "07:00", horario_fim: "07:59:59" }),
    live("399c1cda-7e80-4c5b-9dfe-af64019abf8e", "Palco Positiva Eisenbahn - Isadora & Heloisa", "catalog",
      "https://www.youtube.com/watch?v=9WWazbK1ohc", "991-4",
      { catalog_name: "Palco Positiva Eisenbahn", is_hd: true, is_stereo: true, classificacao_etaria: "AL" }),
  ],
});

/** Returns how many channels were created (0 when the station already has, or once had, any). */
export async function seedKnownChannels(db, channels = knownChannels) {
  return db.begin(async tx => {
    const [station] = await tx`SELECT t.id,i.source_owner_id AS owner FROM tenants t
      JOIN housemix_station_imports i ON i.tenant_id=t.id WHERE t.status='active' ORDER BY t.id LIMIT 1 FOR UPDATE OF t`;
    const rows = station && channels[station.owner];
    if (!rows) return 0;
    const [known] = await tx`SELECT EXISTS(SELECT 1 FROM housemix_commercial_records WHERE tenant_id=${station.id} AND domain='channels')
      OR EXISTS(SELECT 1 FROM housemix_commercial_imports WHERE tenant_id=${station.id} AND domain='channels') AS present`;
    const [device] = await tx`SELECT id FROM local_devices WHERE tenant_id=${station.id} AND status='active' AND device_role='primary_server'
      ORDER BY created_at,id LIMIT 1`;
    if (known.present || !device) return 0;
    for (const [index, { id, ...data }] of rows.entries())
      await appendCommercialRevision(tx, { tenant: station.id, domain: "channels", id, version: 1, device: device.id, subject: station.owner,
        operationId: randomUUID(), inactive: false, data: { ...data, sort_order: index }, request: { kind: "seed" } });
    return rows.length;
  });
}
