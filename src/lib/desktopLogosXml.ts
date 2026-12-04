import { selectLocalProgram } from "./desktopLocalOnAir";
import { logosXml, rotationTime, type ScheduledProgram, type SponsorLogo } from "../../supabase/functions/_shared/sponsorRotation";

type Desktop = NonNullable<Window["houseMixDesktop"]>;
type Program = Parameters<typeof selectLocalProgram>[0][number];
type Logo = SponsorLogo & { user_id: string; ativo: boolean; excluido: boolean };
export type LogoSnapshot = { programs: Program[]; logos: Logo[] };
export const LOGO_ROTATION_MS = 7000;
export const BLANK_LOGO_URL = "https://qazvgmgdidjhbvcuinpy.supabase.co/storage/v1/object/public/xml-files/broadcast/imgblanck.png";
const TRANSPARENT_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==";
const validLocal = (value: string | null | undefined): value is string => !!value && /^file:\/\/[^?#]+\.png$/i.test(value);
const asScheduled = (program: Program | null): ScheduledProgram | null => program ? {
  ...program, estudio: program.estudio || null, dias_semana: program.dias_semana || null,
} : null;

export function eligibleLocalLogos(snapshot: LogoSnapshot, owner: string, now: number) {
  const program = selectLocalProgram(snapshot.programs.filter(p => p.user_id === owner), now);
  const today = rotationTime(new Date(now)).today;
  const logos = snapshot.logos.filter(l => l.user_id === owner && l.ativo && !l.excluido &&
    program && l.programa_id === program.id && l.data_final && l.data_final >= today)
    .sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return { program, logos };
}

/** The rotation uses local time and local PNGs only. Network work is isolated
 * in snapshot reconciliation, never in the seven-second rotation. */
export function startDesktopLogoRotation(options: {
  desktop: Desktop; owner: string; slug: string;
  load: () => Promise<LogoSnapshot>;
  write: (xml: string) => Promise<string>;
  warn: (message: string) => void;
}) {
  const {desktop,owner,slug} = options;
  const key = "housemix:local-sponsor-logos:v1:" + owner + ":" + slug;
  let snapshot: LogoSnapshot = {programs:[],logos:[]};
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (Array.isArray(saved?.programs) && Array.isArray(saved?.logos)) snapshot = {
      programs: saved.programs.filter((p:Program) => p.user_id === owner),
      logos: saved.logos.filter((l:Logo) => l.user_id === owner),
    };
  } catch {}
  let stopped = false, running = false, pending = false, writing = false, renderPending = false;
  let failures = 0, lastSignature = "", selection = "", rotationStart = Date.now();
  let blank = "";
  let retry: ReturnType<typeof setTimeout> | undefined;
  const paths = new Map<string,string>();
  const jobs = new Map<string,Promise<void>>();
  const getBlank = async () => {
    const cached = await desktop.getCachedImageFileUrl(BLANK_LOGO_URL,"logos",slug).catch(()=>null);
    if (validLocal(cached)) return cached;
    // The system's existing blank is preferred. On a fresh offline install
    // materialize the equivalent transparent PNG locally, without cloud access.
    const bytes = Uint8Array.from(atob(TRANSPARENT_PNG), c=>c.charCodeAt(0));
    const asset = await desktop.saveLocalImage(slug,bytes.buffer,"image/png","logos");
    const local = await desktop.getCachedImageFileUrl(asset,"logos",slug);
    if (!validLocal(local)) throw new Error("PNG transparente local indisponível");
    return local;
  };
  let blankJob: Promise<string> | undefined;
  const render = async () => {
    if (stopped) return;
    if (writing) { renderPending = true; return; }
    writing = true;
    try {
      if (!blank) {
        blankJob ||= getBlank().finally(()=>{blankJob=undefined;});
        blank = await blankJob;
      }
      if (stopped) return;
      const now = Date.now();
      const {program,logos} = eligibleLocalLogos(snapshot,owner,now);
      const ready = logos.filter(l=>validLocal(paths.get(l.logo_url || "")));
      const nextSelection = JSON.stringify([program?.id,ready.map(l=>[l.id,l.logo_url])]);
      if (selection !== nextSelection) { selection = nextSelection; rotationStart = now; }
      const logo = ready.length ? ready[Math.floor((now-rotationStart)/LOGO_ROTATION_MS)%ready.length] : null;
      const path = logo ? paths.get(logo.logo_url || "")! : blank;
      const signature = JSON.stringify([program?.id,program?.nome,program?.estudio,logo?.id,logo?.nome,path]);
      if (signature === lastSignature) return;
      const xml = logosXml(asScheduled(program),logo,path,new Date(now));
      const saved = await options.write(xml);
      if (!saved) throw new Error("Gravação local de logos não confirmada");
      lastSignature = signature;
    } catch(error) { if(!stopped) options.warn(String(error)); }
    finally {
      writing=false;
      if(renderPending && !stopped) { renderPending=false; void render(); }
    }
  };
  const resolve = (source: string, allowNetwork: boolean) => {
    if (!source || paths.has(source)) return Promise.resolve();
    const existing=jobs.get(source); if(existing) return existing;
    const job=(async()=>{
      let url=await desktop.getCachedImageFileUrl(source,"logos",slug).catch(()=>null);
      if(!validLocal(url) && allowNetwork && navigator.onLine) url=await desktop.cacheImageFileUrl(source,"logos",slug).catch(()=>null);
      if(validLocal(url) && !stopped) { paths.set(source,url); void render(); }
    })().finally(()=>jobs.delete(source));
    jobs.set(source,job); return job;
  };
  const warm = async (allowNetwork:boolean) => {
    const today=rotationTime(new Date()).today;
    const current=eligibleLocalLogos(snapshot,owner,Date.now()).logos;
    const sources=[...new Set([...current,...snapshot.logos.filter(l=>l.ativo&&!l.excluido&&l.data_final&&l.data_final>=today)].map(l=>l.logo_url || "").filter(Boolean))];
    let index=0;
    await Promise.all(Array.from({length:Math.min(4,sources.length)},async()=>{
      while(!stopped && index<sources.length) await resolve(sources[index++],allowNetwork);
    }));
    return current.every(l=>validLocal(paths.get(l.logo_url || "")));
  };
  const refresh = async () => {
    if(stopped || !navigator.onLine) return;
    if(running) {pending=true;return;}
    running=true; clearTimeout(retry);
    try {
      const data=await options.load();
      if(stopped) return;
      snapshot={programs:data.programs.filter(p=>p.user_id===owner),logos:data.logos.filter(l=>l.user_id===owner)};
      try {localStorage.setItem(key,JSON.stringify(snapshot));} catch {}
      await render();
      const complete=await warm(true);
      if(!complete) throw new Error("Uma ou mais logos do programa no ar ainda não estão no cache");
      failures=0;
    } catch(error) {
      if(!stopped) {
        options.warn(String(error));
        const delay=[5000,15000,30000,60000][Math.min(failures++,3)];
        retry=setTimeout(()=>void refresh(),delay);
      }
    } finally {
      running=false;
      if(pending&&!stopped){pending=false;void refresh();}
    }
  };
  const tick=setInterval(()=>void render(),1000);
  const repair=setInterval(()=>void refresh(),15*60_000);
  void render();
  void warm(false).then(()=>{if(!stopped)void refresh();});
  return { refresh, stop(){stopped=true;clearInterval(tick);clearInterval(repair);clearTimeout(retry);} };
}
