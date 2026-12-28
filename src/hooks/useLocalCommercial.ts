import { useCallback, useEffect, useRef, useState } from "react";

type CalendarEvent={id:string;summary:string;description?:string;location?:string;start:string;end:string;htmlLink:string;allDay?:boolean};
type CalendarResponse={connected?:boolean;events?:CalendarEvent[];url?:string;error?:string};

export type LocalProgramsRequest = NonNullable<NonNullable<Window["houseMixDesktop"]>["localPrograms"]> & {
  subscribeCommercial?: (listener: (snapshot: {cursor:string} | null) => void) => () => void;
  adsReport?: (campaign?:string) => Promise<{importedAt:string|null;counts:Record<string,number>}>;
  studioScene?: (id:string)=>Promise<CommercialRow>;
  studioImagesXml?: ()=>Promise<Blob>;
  broadcastXml?: ()=>Promise<Blob>;
  scriptTicker?: (selected?:string)=>Promise<unknown>;
  blitzHistory?: ()=>Promise<{rows:unknown[]}>;
  expireBlitz?: ()=>Promise<{expired:number}>;
  googleCalendar?: (operation:"events"|"connect"|"disconnect",query?:URLSearchParams)=>Promise<CalendarResponse>;
  findAgendaScript?: (program:string,airDate:string)=>Promise<string|undefined>;
  mediaBlob?: (hash:string,signal:AbortSignal) => Promise<Blob>;
  subscribePrograms?: (listener:(snapshot:unknown) => void) => () => void;
  subscribeScripts?: (listener:(snapshot:{cursor:string}|null) => void) => () => void;
};
export type CommercialDomain = "channels" | "station-content" | "citations" | "promotions" | "campaigns" | "ads-categories" | "presenters" | "clients" | "blitz" | "agenda" | "promo-screen" | "broadcast" | "studio-web" | "studio-images" | "teleprompters" | "vmix-connections" | "vmix-buttons" | "vmix-presets" | "station-profile" | "station-settings" | "ouvintes" | "sorteio-premios" | "sorteio-sorteios" | "sorteio-premio-programas" | "audience-history" | "poll-history" | "battle-history" | "quiz-history";
export type CommercialRow = { id: string; version: number; data: Record<string, unknown> };
type Catalogue = { rows: CommercialRow[]; canWrite: boolean; conflicts: number; sourceCount: number };
const empty: Catalogue = { rows: [], canWrite: false, conflicts: 0, sourceCount: 0 };

export function useLocalCommercial(domain: CommercialDomain, request?: LocalProgramsRequest) {
  const [catalogue, setCatalogue] = useState<Catalogue>(empty);
  const [loading, setLoading] = useState(Boolean(request));
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const refreshRef = useRef<() => void>(() => {});
  const pending = useRef<{ key: string; value: { domain: CommercialDomain; id: string; expectedVersion: number; operationId: string; inactive: boolean; data: unknown } }>();
  const busy = useRef(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  useEffect(() => {
    if (!request) return;
    let live = true, reading = false, dirty = false;
    setLoading(true);
    setCatalogue(empty);
    function refresh() {
      if (!live) return;
      if (reading) { dirty = true; return; }
      reading = true; dirty = false;
      void request!("commercial-list", domain).then(value => {
        if (!live) return;
        const result = value as Catalogue;
        if (!Array.isArray(result?.rows) || typeof result.canWrite !== "boolean") throw new Error("invalid_commercial_page");
        setCatalogue(result); setError("");
      }).catch(problem => {
        if (!live) return;
        setCatalogue(previous => ({ ...previous, canWrite: false }));
        setError(String(problem).includes("commercial_import_required") ? "Este módulo ainda não foi importado para o banco local." : "Não foi possível consultar o banco local. Nenhuma consulta online será feita.");
      }).finally(() => { reading = false; if (live) setLoading(false); if (dirty) refresh(); });
    }
    refreshRef.current = refresh;
    const subscribe = request.subscribeCommercial ?? window.houseMixDesktop?.onLocalCommercial;
    const off = subscribe?.(snapshot => {
      if (!live) return;
      setConnected(Boolean(snapshot));
      if (snapshot) refresh();
    });
    if(!request.subscribeCommercial)void request("commercial-watch").catch(() => { if (live) setConnected(false); });
    refresh();
    return () => { live = false; refreshRef.current = () => {}; off?.(); if(!request.subscribeCommercial)void request("commercial-unwatch").catch(() => {}); };
  }, [domain, request]);
  const refresh = useCallback(() => refreshRef.current(), []);
  async function commit(id: string | null, expectedVersion: number, data: unknown, inactive = false) {
    if (!request || busy.current) throw new Error("Gravação local indisponível.");
    const key = JSON.stringify([id, expectedVersion, inactive, data]);
    if (pending.current && pending.current.key !== key) throw new Error("Há uma gravação sem confirmação. Repita a mesma operação antes de alterar o cadastro.");
    if (!pending.current) pending.current = { key, value: { domain, id: id || crypto.randomUUID(), expectedVersion, operationId: crypto.randomUUID(), inactive, data } };
    busy.current = true;
    try {
      const result = await request("commercial-save", pending.current.value) as CommercialRow;
      if (result?.id !== pending.current.value.id || result.version !== expectedVersion + 1) throw new Error("Confirmação de gravação inválida.");
      pending.current = undefined; setUnconfirmed(false); refresh(); return result;
    } catch (problem) {
      const message = String(problem);
      const rejected = /commercial_(?:version_conflict|write_forbidden|import_required|program_link_missing|media_missing|record_capacity_exceeded|agenda_linked)|invalid_commercial_operation|idempotency_conflict/.test(message);
      if (rejected) { pending.current = undefined; setUnconfirmed(false); refresh(); }
      else setUnconfirmed(true);
      if (message.includes("commercial_version_conflict")) throw new Error("O cadastro foi alterado. Abra a versão mais recente antes de editar novamente.");
      if(message.includes("commercial_agenda_linked"))throw new Error("O vínculo entre Agenda e Blitz precisa ser preservado. Atualize a Blitz vinculada.");
      throw problem;
    } finally { busy.current = false; }
  }
  return { ...catalogue, loading, error, connected, refresh, commit, unconfirmed };
}
