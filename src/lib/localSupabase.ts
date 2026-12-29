import { setStationZone, stationZone } from "@/lib/stationZone";
import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import { LocalChannel, localFunction, VIDEO_BUCKET, videoBucket } from "./localServices";
import { localMusicTables } from "./localMusicTables";
import { accountFunction, sitePublish, siteTables } from "./localSite";
import { createLocalTableClient, type LocalRecord, type LocalTables } from "./localTableClient";

/**
 * Local mode: the House Mix screens keep their own code and layout. Only the database client behind them
 * changes, to the station's local database. Tables with no local equivalent keep answering "unavailable".
 */
const MEDIA = /^(?:housemix:\/\/desktop)?(\/__housemix_program_media\/[a-f0-9]{64})(?:\?.*)?$/;
/** A station image stored in the local database, without the "?t=" some screens add; null for anything else. */
export const localMediaReference = (value: unknown) => typeof value === "string" ? MEDIA.exec(value.trim())?.[1] ?? null : null;

type Row = Record<string, unknown>;
const text = (value: unknown, max: number) => String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").slice(0, max).trim();
const plain = (html: unknown) => {
  const parsed = new DOMParser().parseFromString(String(html ?? "").replace(/<\/(?:p|h[1-6]|li|section|div)>|<br\s*\/?>/gi, "$&\n"), "text/html");
  return parsed.body.textContent ?? "";
};
const SCRIPT_COLUMNS = ["programa_nome", "programa_id", "estudio", "titulo", "subtitulo", "tipo_programa", "data_programa", "horario",
  "conteudo_html", "participantes", "status", "tickertitulos", "agendado_para_envio", "enviado_agendamento", "xml_pushed_at",
  "configuracoes", "created_at", "updated_at"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: stationZone() });

/** What the ticker, the agenda and geral.xml read, taken from the complete script. */
export function scriptSummary(row: Row, inactive = false) {
  const airTime = String(row.horario ?? "").slice(0, 5), airDate = String(row.data_programa ?? "").slice(0, 10);
  const raw = Object.fromEntries(SCRIPT_COLUMNS.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
  const program = text(row.programa_nome, 160) || "Programa";
  return {
    title: text(row.titulo, 160) || program, program, studio: text(row.estudio, 120) || "Estúdio",
    airDate: /^\d{4}-\d{2}-\d{2}$/.test(airDate) ? airDate : today(), airTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(airTime) ? airTime : "00:00",
    text: text(plain(row.conteudo_html), 8000) || program, inactive, raw,
  };
}

const PRESENTER_FIELDS = ["nome", "cargo", "categoria", "instagram", "whatsapp"];
/** The presenter store takes the whole record; the screens may send a single field. */
export function presenterRecord(current: Row, patch: Row) {
  const next = { ...current, ...patch };
  const image = (field: string) => {
    if (!(field in patch)) return {};
    const value = localMediaReference(next[field]);
    // An image that is still the old cloud address was not in the backup: keep the record as it is.
    return value ? { [field]: value } : next[field] ? {} : { [field]: null };
  };
  return { ...Object.fromEntries(PRESENTER_FIELDS.map(field => [field, text(next[field], 480)])), ativo: next.ativo !== false,
    ...image("foto"), ...image("background_url") };
}

const AGENDA_FIELDS = ["data", "periodo_inicio", "periodo_fim", "horario_gravacao", "horario_gravacao_fim", "local", "descricao", "recorrencia",
  "prioridade", "status", "tipo_evento", "youtube_titulo", "youtube_descricao", "edicao_notas", "programa_id", "youtube_url", "artes_urls",
  "excecoes", "edicao_concluida", "participantes"];
const STATION_PROFILE_ID = "2408de17-978b-467f-96a8-0898cf09e2bc";
const COMPANY_FIELDS = ["nome", "cnpj", "logo", "background_url", "endereco", "telefone_comercial", "telefone_participacao", "cliente_desde",
  "executiva_venda", "site", "instagram", "facebook", "youtube", "instagram_subs", "facebook_subs", "youtube_subs", "video_stream_api_url",
  "timezone", "audio_sources"];
const SETTINGS_FIELDS = ["vmix_shortcuts", "vmix_input_mapping", "vmix_url", "vmix_user", "vmix_pass", "weather_city", "weather_lat", "weather_lon", "cenario_config"];
const CLIENT_FIELDS = ["nome", "nome_empresarial", "cnpj", "cep", "endereco", "cidade", "estado", "telefone", "whatsapp_responsavel", "cliente_desde",
  "nome_contato", "email_cobranca", "categoria", "logo_url", "programa_id", "data_final", "excluido", "excluido_at", "ativo"];
const CHANNEL_FIELDS = ["name", "url", "type", "active", "cover_url", "background_url", "logo_url", "numero_canal", "catalog_name", "is_hd", "is_stereo",
  "classificacao_etaria", "horario_inicio", "horario_fim", "descricao", "estudio", "sort_order"];
const only = (fields: string[]) => (_current: Row, patch: Row) => Object.fromEntries(Object.entries(patch).filter(([key]) => fields.includes(key)));

export function stationTables(request: LocalProgramsRequest, settingsId: string): LocalTables {
  const programs = async () => {
    const snapshot = await request("list") as { programs?: { id: string; data?: Row }[] };
    if (!Array.isArray(snapshot?.programs)) throw new Error("invalid_local_programs");
    return snapshot.programs.filter(row => !row.data?.deleted_at).map(row => ({ ...(row.data ?? {}), id: row.id }));
  };
  // Kept on this computer: personal lists of the script screen that never went to the vMix.
  const here = { browser: true };
  const company = only(COMPANY_FIELDS), sponsorsData = only(CLIENT_FIELDS);
  return {
    // Clientes and the logos of the sponsors of each programme (Link Bio, blitz, relatórios).
    logos_patrocinadores: { domain: "clients", prepare: sponsorsData },
    apresentadores: { domain: "presenters", prepare: presenterRecord },
    programas: { rows: programs, ignoreWrites: true },
    enquetes_agendadas: { domain: "poll-history", readOnly: ["_historyCounts"] },
    batalhas_agendadas: { domain: "battle-history", readOnly: ["_historyCounts"] },
    quiz_agendados: { domain: "quiz-history", readOnly: ["_historyCounts"] },
    agenda_eventos: { domain: "agenda", prepare: only(AGENDA_FIELDS) },
    user_settings: { domain: "station-settings", singletonId: settingsId, prepare: only(SETTINGS_FIELDS) },
    // Configurações: what the station imported, plus what is edited here.
    empresa_config: { domain: "station-profile", singletonId: STATION_PROFILE_ID, prepare: (current, patch) => { setStationZone(patch.timezone); return company(current, patch); } },
    ouvintes: { domain: "ouvintes", stamp: true },
    // Link Bio: one page per station, kept with the station's settings.
    link_bio_pages: { singletonId: settingsId, records: {
      list: async () => {
        const page = await request("commercial-list", "station-settings") as { rows: { id: string; version: number; data: Row }[] };
        const row = page?.rows?.find(item => item.id === settingsId);
        return row ? [{ id: settingsId, version: row.version, inactive: !row.data.link_bio, data: (row.data.link_bio ?? {}) as Row }] : [];
      },
      save: async ({ id, expectedVersion, inactive, current, patch }) => {
        const data = inactive ? null : { ...current, ...patch };
        const saved = await request("commercial-save", { domain: "station-settings", id, expectedVersion, operationId: crypto.randomUUID(),
          inactive: false, data: { link_bio: data } }) as { version: number };
        return { id, version: saved.version, inactive, data: data ?? {} } as LocalRecord;
      },
    } },
    video_editor_assets: here,
    // Módulo player: the channels the TV app shows.
    streaming_channels: { domain: "channels", prepare: only(CHANNEL_FIELDS) },
    roteiros: { records: {
      list: async () => {
        const page = await request("script-full") as { rows: { id: string; version: number; inactive: boolean; row: Row }[] };
        if (!Array.isArray(page?.rows)) throw new Error("invalid_script_page");
        return page.rows.map(({ id, version, inactive, row }) => ({ id, version, inactive, data: row }));
      },
      save: async ({ id, expectedVersion, inactive, current, patch }) => {
        const now = new Date().toISOString();
        const row = { created_at: now, ...current, updated_at: now, ...patch };
        const saved = await request("script-save", { id, expectedVersion, operationId: crypto.randomUUID(), data: scriptSummary(row, inactive) }) as { id: string; version: number };
        return { id: saved.id, version: saved.version, inactive, data: row } as LocalRecord;
      },
    } },
    sub_users: { rows: () => [], ignoreWrites: true },
    // Info Music: last played, songs without a text, saved curiosities and blocked songs.
    ...localMusicTables(),
    // Gestor de Site and WhatsApp.
    ...siteTables(request),
    xml_upload_history: here, prompt_templates: here, programa_automacoes: here,
    selected_news: here, selected_cotacoes: here, escalada_news: here,
    news_cache: { rows: () => [], ignoreWrites: true },
  };
}

type Client = { from: unknown; storage: { from: unknown }; functions: { invoke: unknown }; channel?: unknown; removeChannel?: unknown; auth?: { updateUser: unknown } };
type Station = { owner: string; slug: string };
let station: Station | null = null;
/** The station of this computer in local mode (null online). */
export const localStation = () => station;
/** "Abrir módulo locutor" in local mode: its own window with the station's database. */
export const LOCAL_LOCUTOR = "/locutor?app=local-workspace";
let stationRequest: LocalProgramsRequest | null = null;
export const localStationRequest = () => stationRequest;

/** Programs, presenters and company of the station, for the "no ar" of the Link Bio preview. */
async function onAirData(local: ReturnType<typeof createLocalTableClient>) {
  const [programas, apresentadores, empresa] = await Promise.all([
    local.from("programas").select("*"), local.from("apresentadores").select("*"), local.from("empresa_config").select("*").maybeSingle()]);
  return { data: { programas: programas.data ?? [], apresentadores: apresentadores.data ?? [], empresa: empresa.data ?? {} }, error: null };
}

export function installLocalSupabase(client: Client, request: LocalProgramsRequest, target: Station, settingsId: string) {
  const tables = stationTables(request, settingsId);
  const local = createLocalTableClient(request, target.owner, tables);
  const cloudFrom = client.from as (this: unknown, table: string) => unknown;
  station = target;
  stationRequest = request;
  client.from = (table: string) => table in tables ? local.from(table) : cloudFrom.call(client, table);
  // The whole House Mix follows the hours of the station, not the ones of Brasília; checked again for a change made elsewhere.
  const readZone = () => void Promise.resolve(local.from("empresa_config").select("timezone").maybeSingle()).then(({ data }) => setStationZone((data as Row | null)?.timezone)).catch(() => undefined);
  readZone(); setInterval(readZone, 60_000);
  const uploads = new Map<string, string>();
  const bucket = (name: string) => name === VIDEO_BUCKET ? videoBucket : ({
    upload: async (path: string, body: Blob | ArrayBuffer | Uint8Array, options?: { contentType?: string }) => {
      try {
        const blob = body instanceof Blob ? body : new Blob([body as BlobPart], { type: options?.contentType });
        const mime = (blob.type || options?.contentType || "").split(";")[0];
        // XML files are written straight to the vMix folder; only images are stored.
        if (!mime.startsWith("image/")) return { data: { path }, error: null };
        const reference = await request("commercial-upload", { domain: "promotions", bytes: new Uint8Array(await blob.arrayBuffer()), mime });
        if (!localMediaReference(reference)) throw new Error("Envio local não confirmado.");
        uploads.set(name + "/" + path, String(reference));
        return { data: { path }, error: null };
      } catch (problem) { return { data: null, error: { message: problem instanceof Error ? problem.message : String(problem) } }; }
    },
    getPublicUrl: (path: string) => ({ data: { publicUrl: uploads.get(name + "/" + path) ?? "" } }),
    list: async () => ({ data: [], error: null }),
    remove: async () => ({ data: [], error: null }),
    download: async () => ({ data: null, error: { message: "Arquivo indisponível neste computador." } }),
  });
  // The storage getter of supabase-js builds a new object on every read: replaced on this client only.
  Object.defineProperty(client, "storage", { configurable: true, value: { from: bucket } });
  if (client.auth) client.auth.updateUser = async () => ({ data: { user: null },
    error: { message: "Sem internet, a senha é trocada na tela de entrada, em “Esqueci a senha local”." } });
  // The local server already renders these XML files from the saved rows.
  // As with storage, the functions getter builds a new object on every read.
  const imageType = async (sha: string) => {
    const value = await request("media", sha), kind = /^data:image\/(png|jpeg|webp|gif);/.exec(typeof value === "string" ? value : "")?.[1];
    if (!kind) throw new Error("Uma imagem do site não foi encontrada no banco da rádio.");
    return kind === "jpeg" ? "jpg" : kind;
  };
  const input = (options: unknown) => ((options as { body?: Record<string, unknown> } | undefined)?.body) ?? {};
  const invoke = async (name: string, options?: unknown) => name === "public-player-data" ? onAirData(local) :
    name === "site-publish" ? sitePublish(local, input(options), imageType) : /^(?:whatsapp-|social-integrations)/.test(name) ? accountFunction(local, name, input(options)) : /^serve-xml-(?:enquete|batalha|quiz)$/.test(name)
    ? { data: { ok: true }, error: null } : localFunction(name, input(options));
  Object.defineProperty(client, "functions", { configurable: true, value: { invoke } });
  // Live channels: between the windows of this computer.
  client.channel = (name: string, options?: ConstructorParameters<typeof LocalChannel>[1]) => new LocalChannel(name, options);
  Object.defineProperty(client, "realtime", { configurable: true, value: { channel: (name: string) => new LocalChannel(name) } });
  client.removeChannel = (channel: LocalChannel) => channel.unsubscribe();
}
