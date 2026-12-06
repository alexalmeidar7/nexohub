// HOUSEMIX_MUSIC_AUTHORITY_20261203
import { decodeMusicBytes } from "../_shared/musicByteEncoding.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const MOJIBAKE_PATTERN = /(Ã.|Â.|â[\u0080-\u00BF]|ðŸ|ï¿½|�)/g;
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

const decodeBuffer = (buffer: ArrayBuffer, encoding: string, fatal = false): string | null => {
  try {
    return new TextDecoder(encoding, { fatal }).decode(buffer);
  } catch {
    return null;
  }
};

const scoreDecodedText = (value: string): number => {
  if (!value) return Number.NEGATIVE_INFINITY;

  const replacementCount = value.match(/\uFFFD/g)?.length ?? 0;
  const mojibakeCount = value.match(MOJIBAKE_PATTERN)?.length ?? 0;
  const controlCount = value.match(CONTROL_CHAR_PATTERN)?.length ?? 0;

  return (
    Math.min(value.length, 1000) * 0.01 -
    replacementCount * 120 -
    mojibakeCount * 14 -
    controlCount * 25
  );
};

function decodeXmlBuffer(buffer: ArrayBuffer, contentType: string): string {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const addCandidate = (value: string | null) => {
    if (!value) return;
    if (seen.has(value)) return;
    seen.add(value);
    candidates.push(value);
  };

  const utf8Lenient = decodeBuffer(buffer, "utf-8", false) ?? "";
  addCandidate(utf8Lenient);

  const charsetMatch = contentType.match(/charset=([^\s;]+)/i);
  const headerCharset = charsetMatch ? charsetMatch[1].toLowerCase() : "";
  const xmlEncodingMatch = utf8Lenient.match(/<\?xml[^>]+encoding=["']([^"']+)["']/i);
  const xmlEncoding = xmlEncodingMatch ? xmlEncodingMatch[1].toLowerCase() : "";

  for (const encoding of [...new Set([headerCharset, xmlEncoding].filter(Boolean))]) {
    addCandidate(decodeBuffer(buffer, encoding, false));
  }

  addCandidate(decodeBuffer(buffer, "utf-8", true));
  addCandidate(decodeBuffer(buffer, "windows-1252", false));
  addCandidate(decodeBuffer(buffer, "iso-8859-1", false));

  if (!candidates.length) return utf8Lenient;

  const best = candidates.reduce((winner, current) =>
    scoreDecodedText(current) > scoreDecodedText(winner) ? current : winner
  );

  return best.replace(/^\uFEFF/, "");
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isNaN(code) ? _ : String.fromCodePoint(code);
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isNaN(code) ? _ : String.fromCodePoint(code);
    });
}

function normalizeMusicText(value: string): string {
  return decodeHtmlEntities(value).trim().normalize("NFC");
}

// Simple XML text extractor (no DOMParser in Deno)
function extractTag(xml: string, ...tags: string[]): string {
  for (const tag of tags) {
    const regex = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "i");
    const match = xml.match(regex);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return "";
}

function getCurrentProgram(
  programas: { nome: string; horario_inicio: string; horario_fim: string; dias_semana: string[] | null; variavel: boolean; data_variavel: string | null; ativo: boolean }[]
): string {
  const now = new Date();
  const dias = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  const diaAtual = dias[now.getDay()];
  const horaAtual = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const todayStr = now.toISOString().slice(0, 10);

  for (const p of programas) {
    if (!p.ativo) continue;
    if (p.variavel) {
      if (p.data_variavel === todayStr && horaAtual >= p.horario_inicio && horaAtual < p.horario_fim) return p.nome;
    } else {
      if (p.dias_semana?.includes(diaAtual) && horaAtual >= p.horario_inicio && horaAtual < p.horario_fim) return p.nome;
    }
  }
  return "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  try {
    // Get ALL users that can have a music source:
    //   - `music_xml_url` set (online mode)
    //   - `music_source_mode` in ('pasta','both') (local mode — file uploaded
    //     to Storage by MusicaNoAr; we fall back to reading it here so history
    //     is recorded 24/7 as long as the operator has a Nexo tab open somewhere).
    const { data: settings, error: settingsErr } = await supabase
      .from("user_settings")
      .select("user_id, music_xml_url, music_source_mode, dashboard_items, updated_at");

    if (settingsErr || !settings?.length) {
      return new Response(JSON.stringify({ processed: 0, message: "No users" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const candidates = settings.filter((s: any) => {
      const url = (s.music_xml_url || "").trim();
      return !!url && String(s.music_source_mode||"online").toLowerCase()==="online";
    });

    let inserted = 0;
    const deadline = Date.now() + 40_000;
    let timedOut = false;

    const processUser = async (setting: any) => {
      try {
        const url = (setting.music_xml_url || "").trim();
        const mode = (setting.music_source_mode || "").toLowerCase();
        const useOnline = !!url && mode !== "pasta";
        const useLocal = false;

        let text = "";

        if (useOnline) {
          const freshUrl=new URL(url);freshUrl.searchParams.set("_housemix_music",String(Date.now()));
          const response = await fetch(freshUrl.toString(), {
            headers: {
              "User-Agent": "Mozilla/5.0 (compatible; MusicMonitor/1.0)",
              Accept: "application/xml, text/xml, */*",
            },
            signal: AbortSignal.timeout(4000),
          });
          if(!response.ok)return;
          const buffer = await response.arrayBuffer();
          text = decodeMusicBytes(buffer, response.headers.get("content-type") || "");
        }

        if (!text) return;

        // Parse music data
        const titulo = normalizeMusicText(extractTag(text, "nome_musica", "titulo", "title"));
        const artista = normalizeMusicText(extractTag(text, "interprete", "nome_interprete", "artista", "artist"));

        if (!titulo || titulo === "Sem título" || !artista || artista === "Desconhecido") return;
        if (/\uFFFD/.test(titulo + artista)) {
          console.warn("Music metadata already contains replacement characters after byte decoding; skipping corrupt history entry");
          return;
        }

        // The backend monitor publishes the station snapshot, not an independent history row.
        // Do not consume stale uploaded files. Local/BOTH mode is collected by the primary HMD.
        const current=(setting.dashboard_items||{}) as Record<string,any>;
        const key=(v:unknown)=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
        const sameTrack=key(current.music_current_title)===key(titulo)&&key(current.music_current_artist)===key(artista);
        const rawDuration=extractTag(text,'duracao','duration');
        let duracao=0;
        if(rawDuration.includes(':')){const a=rawDuration.split(':').map(Number);if(a.every(Number.isFinite)&&a.length<=3)duracao=a.reduce((s,n)=>s*60+n,0);}
        else {const n=Number(rawDuration.replace(',','.'));if(Number.isFinite(n)&&n>0)duracao=n>60000?n/1000:n;}
        const now=Date.now();
        const rawStart=extractTag(text,'horario','hora','hora_inicio','horainicio','time','start_time','data_hora').trim();
        let start=now;let explicitStart=false;
        if(/^\d{1,2}:\d{2}(:\d{2})?$/.test(rawStart)){
          const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));
          const y=parts.find(x=>x.type==='year')?.value,m=parts.find(x=>x.type==='month')?.value,d=parts.find(x=>x.type==='day')?.value;
          const hh=rawStart.padStart(rawStart.includes(':')&&rawStart.split(':')[0].length===1?rawStart.length+1:rawStart.length,'0');
          const value=Date.parse(`${y}-${m}-${d}T${hh.split(':').length===2?hh+':00':hh}-03:00`);
          if(Number.isFinite(value)){explicitStart=true;start=value;if(start>now+300000)start-=86400000;}
        }else if(/^\d{4}-\d{2}-\d{2}[T ]/.test(rawStart)){
          const raw=rawStart.replace(' ','T');const value=Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw:raw+'-03:00');if(Number.isFinite(value)){start=value;explicitStart=true;}
        }
        if(start>now+300000||now-start>Math.max(600000,(duracao||180)*1000+60000))return;
        const oldStart=Number(current.music_start_time||0);
        if(oldStart>start)return;
        if(sameTrack&&(!explicitStart||start-oldStart<Math.max(30000,Math.min(120000,(Number(current.music_current_duration)||duracao||180)*750))))return;
        const {data:blocked,error:blockedError}=await supabase.from('infomusic_excecoes').select('termo,capa_url,artista_url,background_url').eq('user_id',setting.user_id);
        if(blockedError)throw blockedError;
        const realBreak=[titulo,artista].some(v=>['break','intervalo','commercial break','intervalo comercial'].includes(key(v)));
        const exception=!realBreak?(blocked||[]).find((r:any)=>key(r.termo)&&(key(titulo).includes(key(r.termo))||key(artista).includes(key(r.termo)))):null;
        if(exception&&current.music_current_excecao&&key(current.music_current_excecao.termo)===key(exception.termo)&&!current.music_current_title&&!current.music_current_artist)return;
        const patch={...current,music_current_title:exception?'':titulo,music_current_artist:exception?'':artista,music_current_cover:exception?(exception.capa_url||''):extractTag(text,'capa','cover','musica_capa'),music_current_duration:exception?0:duracao,music_current_duracao:exception?0:duracao,music_start_time:start,music_source:'online',music_current_excecao:exception||null,music_current_curiosity:'',music_current_curiosity_track:'',music_current_curiosity_expires_at:null,music_deezer_artist_img:''};
        // Compare the original snapshot to avoid overwriting a new reading received while fetching XML.
        const {data:updated,error:publishError}=await supabase.from('user_settings').update({dashboard_items:patch,updated_at:new Date(now).toISOString()}).eq('user_id',setting.user_id).eq('updated_at',setting.updated_at).select('user_id');
        if(publishError)throw publishError;
        if(updated?.length)inserted++;
      } catch {
        // Skip this user on error
      }
    };

    // Processa em lotes paralelos com limite de tempo global, para nunca
    // estourar o tempo de execução quando há muitos usuários/XMLs lentos.
    const CONCURRENCY = 8;
    let processed = 0;
    for (let i = 0; i < candidates.length; i += CONCURRENCY) {
      if (Date.now() > deadline) {
        timedOut = true;
        break;
      }
      const batch = candidates.slice(i, i + CONCURRENCY);
      await Promise.allSettled(batch.map((s: any) => processUser(s)));
      processed += batch.length;
    }

    return new Response(JSON.stringify({ processed, total: candidates.length, inserted, timedOut }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
