import { decodeMusicBytes } from "../_shared/musicByteEncoding.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function decodeXmlLabel(value:string):string {
 return value.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/,"$1").replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(whole,key:string)=>{
  const entities:Record<string,string>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'"};
  if(key[0]!=="#")return entities[key.toLowerCase()]??whole;
  const n=key[1].toLowerCase()==="x"?parseInt(key.slice(2),16):parseInt(key.slice(1),10);
  return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):whole;
 }).normalize("NFC");
}
type MusicPayload = {
  titulo: string;
  artista: string;
  capa: string;
  horario?: string;
  duracao?: number;
};

/**
 * Fast path: read music from dashboard_items (DB only, no external fetch).
 * Returns null when dashboard_items has no valid music.
 */
function epochMilliseconds(raw:unknown):number|null{
 const n=typeof raw==="number"||typeof raw==="string"&&/^\d{10,13}$/.test(raw)?Number(raw):NaN;
 if(!Number.isFinite(n))return null;
 const ms=n>=946684800&&n<4102444800?n*1000:n;
 return ms>=946684800000&&ms<4102444800000?Math.trunc(ms):null;
}
function commercialBreak(music:MusicPayload|null|undefined):boolean{
 return !!music&&[music.titulo,music.artista].some(v=>["break","intervalo","commercial break"].includes((v||"").trim().toLowerCase()));
}
function readMusicFromDashboard(dashboardItems: Record<string, any> | null) {
  if (!dashboardItems?.music_current_title) return null;
  const title = dashboardItems.music_current_title;
  if (title === "Sem título" || title === "Sem titulo") return null;
  return {
    musicData: {
      titulo: title,
      artista: dashboardItems.music_current_artist || "",
      capa: dashboardItems.music_current_cover || "",
      duracao: (() => {
        // A canonical zero means the current duration is unknown; never reuse a previous track's legacy value.
        const raw = dashboardItems.music_current_duration ?? dashboardItems.music_current_duracao;
        const n = Number(raw);
        return Number.isFinite(n) && n > 0 ? n : undefined;
      })(),
    } as MusicPayload,
    musicStartTime: epochMilliseconds(dashboardItems.music_start_time),
    deezerArtistImg: (dashboardItems.music_deezer_artist_img as string) || "",
  };
}

function damagedMusic(music: MusicPayload | null | undefined): boolean {
  return !!music && /\uFFFD/.test(music.titulo + music.artista);
}
function sameMusicLabel(a: string, b: string): boolean {
  const key = (x: string) => Array.from(x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim());
  const x = key(a), y = key(b);
  return x.length === y.length && x.every((c,i) => c === y[i] || c === "\uFFFD");
}
function mergeMusicPayload(primary: MusicPayload | null, fallback: MusicPayload | null): MusicPayload | null {
  if (!primary) return fallback;
  if (!fallback) return primary;
  if (!sameMusicLabel(primary.titulo, fallback.titulo) || (primary.artista && !sameMusicLabel(primary.artista, fallback.artista))) return primary;
  const canRepair = !damagedMusic(fallback);

  return {
    titulo: canRepair && primary.titulo.includes("\uFFFD") ? fallback.titulo : primary.titulo,
    artista: canRepair && primary.artista.includes("\uFFFD") ? fallback.artista : primary.artista || fallback.artista,
    capa: primary.capa || fallback.capa,
    horario: primary.horario || fallback.horario,
    duracao: primary.duracao || fallback.duracao,
  };
}

/**
 * Slow path: fetch XML from external URL (used as fallback only).
 */
async function fetchMusicFromXml(xmlUrl: string): Promise<MusicPayload | null> {
  try {
    const xmlResp = await fetch(xmlUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; PublicPlayer/1.0)",
        Accept: "application/xml, text/xml, */*",
        "Cache-Control": "no-cache, no-store",
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!xmlResp.ok) return null;
    const xmlText = decodeMusicBytes(await xmlResp.arrayBuffer(), xmlResp.headers.get("content-type") || "");

    const extractTag = (...tags: string[]) => {
      for (const tag of tags) {
        const match = xmlText.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
        if (match?.[1]?.trim()) return decodeXmlLabel(match[1]);
      }
      return "";
    };

    const titulo = extractTag("nome_musica", "musica_atual", "titulo", "title");
    if (!titulo || titulo.toLowerCase() === "sem título" || titulo.toLowerCase() === "sem titulo") return null;

    const artista = extractTag("interprete", "nome_interprete", "artista_atual", "artista", "artist");
    const capa = extractTag("capa", "musica_capa", "cover", "album_art", "artwork", "imagem");
    const horario = extractTag("horario");
    const duracaoRaw = extractTag("duracao", "duration");
    let duracao = 0;

    if (duracaoRaw.includes(":")) {
      const parts = duracaoRaw.split(":").map(Number);
      if (parts.length === 2) duracao = parts[0] * 60 + parts[1];
      else if (parts.length === 3) duracao = parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else {
      duracao = parseFloat(duracaoRaw) || 0;
      if (duracao > 600) duracao = duracao / 1000;
    }

    return { titulo, artista: artista || "Desconhecido", capa, horario: horario || undefined, duracao: duracao || undefined };
  } catch {
    return null;
  }
}

// The physical automation file is uploaded to xml-files by MusicaNoAr.
// Use the station's configured storage object, never another station's file.
async function fetchMusicSource(client: Pick<ReturnType<typeof createClient<any>>, "storage">, userId:string, settings: any, current:MusicPayload|null):Promise<MusicPayload|null> {
 const items=settings?.dashboard_items || {};
 const localPath=typeof items.local_xml_storage_path==="string"?items.local_xml_storage_path:"";
 const candidates:string[]=[];
 const addLocal=()=>{
  const paths=[localPath,`${userId}/local-xml-${userId}.xml`,`local-xml-${userId}.xml`];
  for(const path of paths) {
   if(!path || !path.endsWith(`local-xml-${userId}.xml`) || path.includes("..")) continue;
   const url=client.storage.from("xml-files").getPublicUrl(path).data.publicUrl;
   if(url&&!candidates.includes(url))candidates.push(url);
  }
 };
 const mode=String(settings?.music_source_mode||"").toLowerCase();
 if(mode==="pasta" || mode==="both" || !settings?.music_xml_url)addLocal();
 if(mode!=="pasta" && typeof settings?.music_xml_url==="string" && settings.music_xml_url)candidates.push(settings.music_xml_url);
 for(const url of candidates) {
  let fresh:string;
  try{const parsed=new URL(url); if(!/^https?:$/.test(parsed.protocol))continue; parsed.searchParams.set("_nexo_music",Date.now().toString());fresh=parsed.toString();}catch{continue;}
  const value=await fetchMusicFromXml(fresh);
  if(!value || damagedMusic(value))continue;
  // Never roll back to a stale song; only enrich the same active track.
  if(current && (!sameMusicLabel(current.titulo,value.titulo) || (current.artista&&!sameMusicLabel(current.artista,value.artista))))continue;
  return value;
 }
 return null;
}

const fastSupabaseFetch: typeof fetch = (input, init = {}) =>
  fetch(input, { ...init, signal: init.signal ?? AbortSignal.timeout(8000) });

Deno.serve(async (req) => {
  const serverReceivedAt = Date.now();
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const reqUrl = new URL(req.url);
    let slug: string | null = null;
    let section: string | null = null;

    if (req.method === "GET") {
      slug = reqUrl.searchParams.get("slug");
      section = reqUrl.searchParams.get("section");
    } else if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      slug = typeof body?.slug === "string" ? body.slug : null;
      section = typeof body?.section === "string" ? body.section : null;
    } else {
      return new Response(JSON.stringify({ error: "method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!slug || typeof slug !== "string") {
      return new Response(JSON.stringify({ error: "slug is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey, { global: { fetch: fastSupabaseFetch }, auth: { persistSession: false, autoRefreshToken: false } });

    const isUUID = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
    
    let userId: string | null = null;
    let matchedProfile: any = null;

    if (isUUID(slug)) {
      userId = slug;
      // We still need the email for prefix matching logic if we want to be fully backward compatible, 
      // but for bootstrap we mostly need the userId.
    } else {
      const slugLower = slug.toLowerCase().trim();

      // Regra de resolução ESTRITA e DETERMINÍSTICA — nunca mistura donos.
      // A ordem de precedência garante que o mesmo slug sempre resolve o mesmo user_id.
      //
      // 1) Match exato do local-part do email em profiles: "slug@..."
      //    Ex.: slug "positivafm" -> "positivafm@positivafm.com.br"
      let { data, error: profileError } = await supabase
        .from("profiles")
        .select("user_id, email")
        .ilike("email", `${slugLower}@%`)
        .order("email", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (profileError) {
        // Retry curto: falhas momentâneas do banco não devem derrubar o player
        await new Promise((r) => setTimeout(r, 400));
        const retry = await supabase.from("profiles").select("user_id, email")
          .ilike("email", `${slugLower}@%`).order("email", { ascending: true }).limit(1).maybeSingle();
        if (retry.error) throw retry.error;
        data = retry.data;
      }

      // 2) Match exato do local-part em sub_users: resolve para o pai (herança)
      if (!data?.user_id) {
        const { data: sub } = await supabase
          .from("sub_users")
          .select("auth_user_id, parent_user_id, ativo")
          .ilike("email", `${slugLower}@%`)
          .order("email", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (sub?.auth_user_id) {
          userId = (sub.ativo && sub.parent_user_id) ? sub.parent_user_id : sub.auth_user_id;
        }
      }

      // 3) Prefix largo em profiles: "slug*@..." — ordenado por email para determinismo
      //    Ex.: slug "interativafm" -> "interativafmgynaovivo@gmail.com"
      //    IMPORTANTE: NÃO usar substring livre (%slug%) — isso já causou
      //    o slug "interativafm" resolver para "opec@interativafm.net" (dono errado).
      if (!userId && !data?.user_id) {
        const { data: d3 } = await supabase
          .from("profiles")
          .select("user_id, email")
          .ilike("email", `${slugLower}%@%`)
          .order("email", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (d3?.user_id) data = d3 as any;
      }

      // 4) Prefix largo em sub_users
      if (!userId && !data?.user_id) {
        const { data: sub2 } = await supabase
          .from("sub_users")
          .select("auth_user_id, parent_user_id, ativo, email")
          .ilike("email", `${slugLower}%@%`)
          .order("email", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (sub2?.auth_user_id) {
          userId = (sub2.ativo && sub2.parent_user_id) ? sub2.parent_user_id : sub2.auth_user_id;
        }
      }

      if (!userId && data?.user_id) {
        userId = data.user_id;
        matchedProfile = data;
      }

      console.log(`[public-player-data] slug="${slugLower}" -> userId=${userId ?? "null"}`);
    }


    if (!userId) {
      console.log(`[public-player-data] User not found for slug="${slug}" section="${section}"`);
      return new Response(JSON.stringify({ error: "User not found", slug }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    // ADS tracking uses a server-issued visit token, with one count per event.
    if (section === "linkbio_ad_track") {
      const visit=reqUrl.searchParams.get("visit")||"", campaign=reqUrl.searchParams.get("campaign")||"", event=reqUrl.searchParams.get("event")||"";
      if (!isUUID(visit)||!isUUID(campaign)||!["view","click"].includes(event)) return new Response(JSON.stringify({ok:false}),{status:400,headers:{...corsHeaders,"Content-Type":"application/json"}});
      const {data:ad}=await supabase.from("link_bio_ads").select("id").eq("id",campaign).eq("user_id",userId).maybeSingle();
      const {data,error}=ad?await supabase.rpc("link_bio_ad_track",{visit,campaign,event_type:event}):{data:false,error:null};
      return new Response(JSON.stringify({ok:!error&&Boolean(data)}),{headers:{...corsHeaders,"Content-Type":"application/json"}});
    }
    if (section === "linkbio_ad") {
      const reply=(value:unknown)=>new Response(JSON.stringify(value),{headers:{...corsHeaders,"Content-Type":"application/json","Cache-Control":"no-store"}});
      const {data:page}=await supabase.from("link_bio_pages").select("user_id").eq("user_id",userId).eq("published",true).maybeSingle();
      if(!page)return reply({ad:null});
      const [company,programs]=await Promise.all([supabase.from("empresa_config").select("timezone").eq("user_id",userId).maybeSingle(),supabase.from("programas").select("id,horario_inicio,horario_fim,dias_semana,variavel,data_variavel").eq("user_id",userId).eq("ativo",true).ilike("estudio","%fm%")]);
      const getParts=(zone:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
      let parts;try{parts=getParts(company.data?.timezone||"America/Sao_Paulo");}catch{parts=getParts("America/Sao_Paulo");}
      const get=(k:string)=>parts.find(p=>p.type===k)?.value||"";
      const today=get("year")+"-"+get("month")+"-"+get("day"),time=get("hour")+":"+get("minute");
      const days=["domingo","segunda","terca","quarta","quinta","sexta","sabado"];
      const norm=(v:unknown)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/-feira$/,"").trim();
      const live=(programs.data||[]).filter(p=>{const start=String(p.horario_inicio||"").slice(0,5),end=String(p.horario_fim||"").slice(0,5);if(!start||!end||start===end)return false;const overnight=start>end;if(!(overnight?time>=start||time<end:time>=start&&time<end))return false;const date=new Date(today+"T00:00:00Z");if(overnight&&time<end)date.setUTCDate(date.getUTCDate()-1);return p.variavel?String(p.data_variavel||"").slice(0,10)===date.toISOString().slice(0,10):Array.isArray(p.dias_semana)&&p.dias_semana.some((d:unknown)=>norm(d)===days[date.getUTCDay()]);}).sort((a,b)=>Number(Boolean(b.variavel))-Number(Boolean(a.variavel))||String(b.horario_inicio).localeCompare(String(a.horario_inicio)))[0];
      const {data:ads,error}=await supabase.from("link_bio_ads").select("id,program_id,program_ids,image_url,link_url").eq("user_id",userId).eq("active",true).lte("start_date",today).gte("end_date",today);
      if(error)return reply({ad:null});
      const eligible=(ads||[]).filter(a=>{const ids=Array.isArray(a.program_ids)&&a.program_ids.length?a.program_ids:a.program_id?[a.program_id]:[];return !ids.length||ids.includes(live?.id);});
      if(!eligible.length)return reply({ad:null});
      const previous=reqUrl.searchParams.get("previous");
      const options=eligible.length>1?eligible.filter(a=>a.id!==previous):eligible;
      const ad=options[Math.floor(Math.random()*options.length)];
      const {data:visit}=await supabase.from("link_bio_ad_visits").insert({ad_id:ad.id}).select("id").single();
      return reply({ad:visit?{id:ad.id,image_url:ad.image_url,link_url:ad.link_url,visit:visit.id}:null});
    }

    // Public sponsor artwork for published Link Bio only; no commercial records.
    if (section === "linkbio_sponsors") {
      const programId = reqUrl.searchParams.get("program_id");
      const respond = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
        status, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
      if (!programId || !isUUID(programId)) return respond({ logos: [] }, 400);
      const [page, program, company] = await Promise.all([
        supabase.from("link_bio_pages").select("user_id").eq("user_id", userId).eq("published", true).maybeSingle(),
        supabase.from("programas").select("id").eq("user_id", userId).eq("id", programId).eq("ativo", true).maybeSingle(),
        supabase.from("empresa_config").select("timezone").eq("user_id", userId).maybeSingle(),
      ]);
      if (page.error || program.error || company.error) return respond({ error: "Dados temporariamente indisponíveis" }, 503);
      if (!page.data || !program.data) return respond({ logos: [] });
      const dateInZone = (zone: string) => new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
      let today: string;
      try { today = dateInZone(company.data?.timezone || "America/Sao_Paulo"); }
      catch { today = dateInZone("America/Sao_Paulo"); }
      const { data, error } = await supabase.from("logos_patrocinadores")
        .select("id,nome,logo_url").eq("user_id", userId).eq("programa_id", programId)
        .eq("ativo", true).eq("excluido", false).gte("data_final", today).order("id");
      if (error) return respond({ error: "Dados temporariamente indisponíveis" }, 503);
      return respond({ logos: data || [] });
    }

    // ── FAST PATH: active mid-rolls for public Top 10 playback ──────
    if (section === "active_midrolls") {
      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const { data, error } = await supabase
        .from("comercial_preroll")
        .select("*")
        .eq("user_id", userId)
        .eq("active", true)
        .lte("horario_inicio", currentTime)
        .gte("horario_fim", currentTime)
        .eq("is_midroll", true)
        .order("priority", { ascending: true });

      if (error) console.warn("[public-player-data] midrolls error:", error.message);

      return new Response(JSON.stringify({ userId, prerolls: data || [], ...(error ? { ok: false, partial: true } : {}) }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── FAST PATH: now_playing ──────────────────────────────────────
    if (section === "now_playing") {
      const { data: settingsData, error: settingsError } = await supabase
        .from("user_settings")
        .select("music_xml_url, music_source_mode, dashboard_items")
        .eq("user_id", userId)
        .maybeSingle();

      if (settingsError) console.warn("[public-player-data] now_playing error:", settingsError.message);

      const dashboardItems = (settingsData?.dashboard_items ?? null) as Record<string, any> | null;

      const dbMusic = readMusicFromDashboard(dashboardItems);
      let musicData = dbMusic?.musicData ?? null;

      // If the DB snapshot still has no cover, try to enrich it from XML before returning.
      if ((musicData && !commercialBreak(musicData) && (!musicData.capa || damagedMusic(musicData))) || (!musicData && settingsData?.music_xml_url && !dashboardItems?.music_current_excecao)) {
        const xmlMusic = await fetchMusicSource(supabase,userId,settingsData,musicData);
        musicData = mergeMusicPayload(musicData, xmlMusic);
      }

      return new Response(
        JSON.stringify({
          userId,
          musica: musicData?.titulo || "",
          artista: musicData?.artista || "",
          capa: musicData?.capa || "",
          duracao: musicData?.duracao || 0,
          horario: musicData?.horario || "",
          musicData,
          musicStartTime: dbMusic?.musicStartTime ?? epochMilliseconds(dashboardItems?.music_start_time),
          // Bind the source timestamp and artist artwork to the same snapshot
          // as the label. An XML-only fallback may have no reliable epoch.
          syncTrackStartTime: dbMusic?.musicStartTime ?? null,
          musicDeezerArtistImg: dbMusic?.deezerArtistImg || null,
          serverReceivedAt,
          serverSentAt: Date.now(),
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } }
      );
    }

    // ── FULL BOOTSTRAP ──────────────────────────────────────────────
    const now = new Date();
    const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    const [channelsRes, programasRes, apresentadoresRes, prerollRes, empresaRes, shopRes, settingsRes] =
      await Promise.all([
        supabase.from("streaming_channels").select("*").eq("user_id", userId).eq("active", true).order("sort_order", { ascending: true }).order("numero_canal", { ascending: true }),
        supabase.from("programas").select("id, nome, horario_inicio, horario_fim, dias_semana, ativo, selo, estudio, variavel, data_variavel, tipo_programa, capa, thumb, descricao, classificacao_etaria, apresentador_id, apresentadores_ids").eq("user_id", userId).eq("ativo", true).ilike("estudio", "%fm%").order("horario_inicio"),
        supabase.from("apresentadores").select("id, nome, foto, instagram").eq("user_id", userId).eq("ativo", true),
        supabase.from("comercial_preroll").select("*").eq("user_id", userId).eq("active", true).lte("horario_inicio", currentTime).gte("horario_fim", currentTime).order("priority", { ascending: true }),
        supabase.from("empresa_config").select("*").eq("user_id", userId).maybeSingle(),
        supabase.from("shopping_products").select("id, name, description, image_url, price, stock, program_id, payment_url").eq("user_id", userId).eq("active", true).gt("stock", 0),
        supabase.from("user_settings").select("shopping_active, music_xml_url, music_source_mode, dashboard_items").eq("user_id", userId).maybeSingle(),
      ]);

    const isShopActive = settingsRes.data?.shopping_active !== false;
    const dashboardItems = (settingsRes.data?.dashboard_items ?? null) as Record<string, any> | null;

    // Try dashboard first, and enrich missing cover from XML when needed
    const dashboardMusic = readMusicFromDashboard(dashboardItems);
    let musicResult = dashboardMusic;
    const deezerArtistImgFromDash = (dashboardItems?.music_deezer_artist_img as string) || "";
    if ((musicResult?.musicData && !commercialBreak(musicResult.musicData) && (!musicResult.musicData.capa || damagedMusic(musicResult.musicData))) || (!musicResult?.musicData && settingsRes.data?.music_xml_url && !dashboardItems?.music_current_excecao)) {
      const xmlMusic = await fetchMusicSource(supabase,userId,settingsRes.data,musicResult?.musicData ?? null);
      const mergedMusic = mergeMusicPayload(musicResult?.musicData ?? null, xmlMusic);
      if (mergedMusic) {
        musicResult = {
          musicData: mergedMusic,
          musicStartTime: epochMilliseconds(dashboardItems?.music_start_time),
          deezerArtistImg: deezerArtistImgFromDash,
        };
      }
    }

    // Encontra locutor do programa NO AR agora no fuso da emissora
    const stationTz = empresaRes.data?.timezone || "America/Sao_Paulo";
    let localHour = now.getUTCHours();
    let localMin = now.getUTCMinutes();
    let diaAtual = "";
    let todayStr = "";
    try {
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: stationTz,
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour12: false,
      });
      const parts = fmt.formatToParts(now);
      const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
      const wdMap: Record<string, string> = {
        Sun: "Domingo", Mon: "Segunda", Tue: "Terça", Wed: "Quarta", Thu: "Quinta", Fri: "Sexta", Sat: "Sábado"
      };
      const hRaw = parseInt(get("hour"), 10);
      localHour = Number.isFinite(hRaw) ? hRaw % 24 : localHour;
      localMin = parseInt(get("minute"), 10) || localMin;
      diaAtual = wdMap[get("weekday")] || "Segunda";
      todayStr = `${get("year")}-${get("month")}-${get("day")}`;
    } catch {
      const dayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
      diaAtual = dayNames[now.getDay()];
      todayStr = now.toISOString().slice(0, 10);
    }
    const localTime = `${String(localHour).padStart(2, "0")}:${String(localMin).padStart(2, "0")}`;

    const currentProgram = (programasRes.data || []).find((p: any) => {
      const ini = String(p.horario_inicio || "").slice(0, 5);
      const fim = String(p.horario_fim || "").slice(0, 5);
      if (!ini || !fim) return false;
      const inRange = ini <= fim ? (localTime >= ini && localTime <= fim) : (localTime >= ini || localTime <= fim);
      if (!inRange) return false;
      if (p.variavel) return p.data_variavel === todayStr;
      const dias = Array.isArray(p.dias_semana) ? p.dias_semana : [];
      return dias.includes(diaAtual);
    });
    const presenterIds: string[] = currentProgram
      ? (Array.isArray(currentProgram.apresentadores_ids) && currentProgram.apresentadores_ids.length
          ? currentProgram.apresentadores_ids
          : (currentProgram.apresentador_id ? [currentProgram.apresentador_id] : []))
      : [];
    const currentPresenter = presenterIds.length
      ? (apresentadoresRes.data || []).find((a: any) => a.id === presenterIds[0])
      : null;

    return new Response(
      JSON.stringify({
        userId,
        tvPrimaryColor: (typeof dashboardItems?.tv_primary_color === "string" && /^#[0-9a-fA-F]{6}$/.test(dashboardItems.tv_primary_color)) ? dashboardItems.tv_primary_color : "#dc2626",
        channels: channelsRes.data || [],
        programas: programasRes.data || [],
        apresentadores: apresentadoresRes.data || [],
        prerolls: prerollRes.data || [],
        empresa: empresaRes.data || null,
        shopProducts: isShopActive ? (shopRes.data || []) : [],
        shopActive: isShopActive,
        musicData: musicResult?.musicData || null,
        musicStartTime: musicResult?.musicStartTime || null,
        syncTrackStartTime: dashboardMusic?.musicStartTime ?? null,
        musicDeezerArtistImg: musicResult?.deezerArtistImg || deezerArtistImgFromDash || null,
        // Public branding preferences are safe to expose with the station's
        // public player payload; the backing user_settings row remains private.
        playerColors: dashboardItems?.player_colors || null,
        playerBgConfigs: dashboardItems?.player_bg_configs || null,
        currentProgram: currentProgram || null,
        currentPresenter: currentPresenter ? { id: currentPresenter.id, nome: currentPresenter.nome, foto: currentPresenter.foto } : null,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("[public-player-data] fatal:", err);
    return new Response(JSON.stringify({ ok: false, error: "Dados temporariamente indisponíveis", retryable: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
