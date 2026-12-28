import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { localMusicCall } from "@/lib/localMusicTables";

type Song = { artist_key: string; title_key: string; artista: string; musica: string; verdict: "bloqueada" | "duvida"; reason: string; cover_url?: string | null; artist_url?: string | null };
type Word = { term: string; version: number; total: number; songs: { artista: string; musica: string }[] };
export type Cleaning = { enabled: boolean; scannedAt: string | null; rows: Song[]; words: Word[] };
type Tab = "blocked" | "doubt" | "words";
const upper = (value: string) => value.toLocaleUpperCase("pt-BR");
const asTyped = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");

const idOf = (row: Song) => row.artist_key + "\n" + row.title_key;
function Check({ on, part, label, onChange, disabled }: { on: boolean; part?: boolean; label: string; onChange: (next: boolean) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (input.current) input.current.indeterminate = Boolean(part && !on); }, [part, on]);
  return <input ref={input} type="checkbox" aria-label={label} checked={on} disabled={disabled} onChange={event => onChange(event.target.checked)} className="h-6 w-6 shrink-0 cursor-pointer rounded-md accent-[#0055ff] disabled:opacity-50"/>;
}

/** Bloqueadas: the cleaning robot, its doubts and the registered words with the songs each one blocks. */
export default function BlockedMusicWindow({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<Cleaning | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("blocked");
  const [search, setSearch] = useState("");
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  useEffect(() => { setChosen(new Set()); }, [tab]);
  const load = useCallback(() => localMusicCall("cleaning").then(value => { setData(value as Cleaning); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [onClose]);
  const act = async (id: string, work: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try { await work(); await load(); onChanged(); if (done) toast.success(done); return true; }
    catch { toast.error("Não foi possível salvar. Tente de novo."); return false; } finally { setBusy(""); }
  };
  const find = search.trim().toLocaleLowerCase("pt-BR");
  const songs = useMemo(() => (data?.rows ?? []).filter(row => row.verdict === (tab === "doubt" ? "duvida" : "bloqueada") && (!find || `${row.artista} ${row.musica} ${row.reason}`.toLocaleLowerCase("pt-BR").includes(find))), [data, tab, find]);
  const list = (data?.words ?? []).filter(row => !find || row.term.includes(find) || row.songs.some(song => `${song.artista} ${song.musica}`.toLocaleLowerCase("pt-BR").includes(find)));
  const count = (verdict: string) => data?.rows.filter(row => row.verdict === verdict).length ?? 0;
  const tabs: [Tab, string][] = [["blocked", `Bloqueadas pelo robô (${count("bloqueada")})`], ["doubt", `Dúvidas (${count("duvida")})`], ["words", `Palavras que eu cadastrei (${data?.words.length ?? 0})`]];
  const send = (row: Song, op: "block" | "release") => act(row.artist_key + row.title_key, () => localMusicCall("cleaning", { op, artist_key: row.artist_key, title_key: row.title_key }), op === "block" ? "Música bloqueada." : "Música liberada. O robô não bloqueia mais.");
  // "Selecionar todas" marks what is on the list now: with a search, only what was found.
  const picked = songs.filter(row => chosen.has(idOf(row)));
  const pick = (rows: Song[], on: boolean) => setChosen(old => { const next = new Set(old); rows.forEach(row => { if (on) next.add(idOf(row)); else next.delete(idOf(row)); }); return next; });
  const sendAll = (op: "block" | "release") => act("all", async () => {
    for (let index = 0; index < picked.length; index += 200) await localMusicCall("cleaning", { op, songs: picked.slice(index, index + 200).map(row => ({ artist_key: row.artist_key, title_key: row.title_key })) });
  }, `${picked.length} ${picked.length === 1 ? "música" : "músicas"} ${op === "block" ? (picked.length === 1 ? "bloqueada" : "bloqueadas") : (picked.length === 1 ? "liberada" : "liberadas")}.`).then(ok => { if (ok) setChosen(new Set()); });
  const add = () => {
    const known = new Set(data?.words.map(row => row.term)), next = [...new Set(words.split(/[,;\n]+/).map(value => value.normalize("NFC").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ")).filter(value => value && !known.has(value)))];
    if (!next.length) { setWords(""); return; }
    void act("add", async () => {
      // A word removed before keeps its number of changes: the list of all of them says which one it is at.
      const before = new Map<string, number>();
      for (let offset = 0; ; offset += 100) { const page = await localMusicCall("catalog", { kind: "blocked", offset, limit: 100 }) as { rows: { term: string; version: number }[]; total: number }; page.rows.forEach(row => before.set(row.term, row.version)); if (!page.rows.length || offset + page.rows.length >= page.total) break; }
      for (const term of next) await localMusicCall("save-blocked", { operation_id: crypto.randomUUID(), term, active: true, expected_version: before.get(term) ?? 0 });
    }, next.length === 1 ? "Palavra cadastrada." : "Palavras cadastradas.").then(ok => { if (ok) setWords(""); });
  };
  const soft = "rounded-full bg-[#eaf0fa] px-4 py-2 text-[13px] font-bold text-[#0a2540] hover:bg-[#dbe6f7] disabled:opacity-50", blue = "rounded-full bg-[#0055ff] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#0049dd] disabled:opacity-50";
  return createPortal(<div role="dialog" aria-modal="true" aria-label="Músicas bloqueadas" className="fixed inset-0 z-[10000] grid place-items-center bg-[#050914]/75 p-5 text-[#0a2540]">
    <div className="flex h-[min(820px,100%)] w-full max-w-[1180px] flex-col overflow-hidden rounded-3xl bg-[#f3f6fb]">
      <header className="flex items-center bg-[#0055ff] px-7 py-4 text-white"><h2 ref={element => { asTyped(element); element?.style.setProperty("color", "#fff", "important"); }} className="flex-1 text-[17px] font-extrabold">Músicas bloqueadas</h2><button type="button" aria-label="Fechar" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-white/15 hover:bg-white/25"><X size={18} color="#fff"/></button></header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-6">
        <label className="flex cursor-pointer items-center gap-5 rounded-2xl bg-white px-6 py-4"><span className="flex-1"><b className="block text-[17px] font-extrabold">Robô de limpeza</b><span className="text-sm text-slate-600">{data?.enabled === false ? "Desligado. O que já está bloqueado continua, mas nada novo entra aqui." : "Lê as tocadas e bloqueia sozinho vinhetas, aberturas e programas gravados."}</span></span>
          {busy === "robot" && <Loader2 size={18} className="animate-spin text-[#0055ff]"/>}
          <input type="checkbox" role="switch" aria-label="Robô de limpeza" className="peer sr-only" checked={data?.enabled ?? true} disabled={!data || Boolean(busy)} onChange={event => { const enabled = event.target.checked; void act("robot", () => localMusicCall("cleaning", { op: "enabled", enabled }), enabled ? "Robô ligado." : "Robô desligado."); }}/>
          <span aria-hidden className={"relative h-8 w-[58px] shrink-0 rounded-full transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-[#0055ff]/30 " + (data?.enabled === false ? "bg-slate-300" : "bg-[#0055ff]")}><i className={"absolute top-1 h-6 w-6 rounded-full bg-white transition-[left] " + (data?.enabled === false ? "left-1" : "left-[30px]")}/></span></label>
        <div className="flex flex-wrap items-center gap-2.5" role="tablist">{tabs.map(([key, name]) => <button key={key} type="button" role="tab" aria-selected={tab === key} ref={asTyped} onClick={() => setTab(key)} className={"rounded-full px-5 py-2.5 text-sm font-bold " + (tab === key ? "bg-[#0a1a3c] text-white" : "bg-white text-[#0a2540] hover:bg-[#eaf0fa]")}>{name}</button>)}
          <span className="relative ml-auto min-w-[230px]"><Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500"/><input aria-label="Procurar" placeholder="Procurar" value={search} onChange={event => setSearch(event.target.value)} className="h-11 w-full rounded-full bg-white pl-11 pr-4 text-sm font-medium outline-none focus:ring-4 focus:ring-[#0055ff]/20"/></span></div>
        {tab === "words" && <div className="flex flex-wrap gap-2.5 rounded-2xl bg-white p-3"><input aria-label="Palavra nova" placeholder="Palavra nova. Separe várias por vírgula" value={words} onChange={event => setWords(event.target.value)} onKeyDown={event => { if (event.key === "Enter") add(); }} className="h-11 min-w-[260px] flex-1 rounded-xl bg-[#f3f6fb] px-4 text-sm font-semibold outline-none focus:ring-4 focus:ring-[#0055ff]/20"/><button type="button" ref={asTyped} disabled={!words.trim() || Boolean(busy)} className={blue + " px-6"} onClick={add}>Cadastrar</button></div>}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-white">
        {data && tab !== "words" && songs.length > 0 && <div className={"flex min-h-[64px] shrink-0 flex-wrap items-center gap-3 border-b border-slate-200 px-6 py-2.5 " + (picked.length ? "bg-[#e5eeff]" : "")}>
          <label className="flex flex-1 cursor-pointer items-center gap-4 text-[15px] font-bold"><Check label="Selecionar todas" on={picked.length === songs.length} part={picked.length > 0} disabled={Boolean(busy)} onChange={on => pick(songs, on)}/>{!picked.length ? "Selecionar todas" : picked.length === songs.length ? `Todas selecionadas (${songs.length})` : `${picked.length} ${picked.length === 1 ? "selecionada" : "selecionadas"}`}</label>
          {picked.length > 0 && <>{busy === "all" && <Loader2 size={18} className="animate-spin text-[#0055ff]"/>}
            {tab === "doubt" ? <><button type="button" ref={asTyped} disabled={Boolean(busy)} className={blue + " px-6"} onClick={() => void sendAll("block")}>Bloquear {picked.length}</button><button type="button" ref={asTyped} disabled={Boolean(busy)} className={soft + " !bg-white"} onClick={() => void sendAll("release")}>{picked.length === 1 ? "É música" : "São músicas"}</button></> : <button type="button" ref={asTyped} disabled={Boolean(busy)} className={blue + " px-6"} onClick={() => void sendAll("release")}>Liberar {picked.length}</button>}
            <button type="button" ref={asTyped} className="px-2 py-2 text-[13px] font-bold underline" onClick={() => setChosen(new Set())}>Limpar</button></>}
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!data && <p role="status" className="py-10 text-center text-sm text-slate-600">{failed ? "Não foi possível ler a lista agora." : "Lendo as músicas tocadas…"}</p>}
          {data && tab !== "words" && songs.map(row => <div key={idOf(row)} className={"grid grid-cols-[24px_minmax(0,1fr)] items-center gap-x-5 gap-y-1 border-t border-slate-200 px-6 py-3.5 first:border-0 md:grid-cols-[24px_minmax(0,1fr)_minmax(0,300px)_auto] " + (chosen.has(idOf(row)) ? "bg-[#f3f7ff]" : "")}>
            <Check label={`Selecionar ${upper(row.musica)}`} on={chosen.has(idOf(row))} disabled={Boolean(busy)} onChange={on => pick([row], on)}/>
            <div className="min-w-0"><b className="block truncate text-[15.5px] font-bold" title={row.musica}>{upper(row.musica)}</b><span className="block truncate text-[13px] text-slate-600">{upper(row.artista)}</span></div><span className="text-[13px] text-slate-600">{row.reason}</span>
            <div className="flex gap-2">{tab === "doubt" ? <><button type="button" ref={asTyped} disabled={Boolean(busy)} className={blue} onClick={() => void send(row, "block")}>Bloquear</button><button type="button" ref={asTyped} disabled={Boolean(busy)} className={soft} onClick={() => void send(row, "release")}>É música</button></> : <button type="button" ref={asTyped} disabled={Boolean(busy)} className={soft} onClick={() => void send(row, "release")}>Liberar</button>}</div></div>)}
          {data && tab === "words" && list.map(row => <div key={row.term} className="grid items-center gap-x-5 gap-y-1 border-t border-slate-200 px-6 py-3.5 first:border-0 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto]"><b className="truncate text-[15.5px] font-bold" title={row.term}>{upper(row.term)}</b>
            <span className="text-[13px] leading-relaxed text-slate-600">{row.total ? <><b className="text-[#0a2540]">Bloqueia {row.total}:</b> {row.songs.map(song => `${upper(song.musica)} (${upper(song.artista)})`).join(", ")}{row.total > row.songs.length ? ` e mais ${row.total - row.songs.length}` : ""}</> : "Nenhuma música tocada tem esta palavra."}</span>
            <button type="button" ref={asTyped} disabled={Boolean(busy)} className={soft} onClick={() => void act(row.term, () => localMusicCall("save-blocked", { operation_id: crypto.randomUUID(), term: row.term, active: false, expected_version: row.version }), "Palavra removida.")}>Remover</button></div>)}
          {data && (tab === "words" ? !list.length : !songs.length) && <p className="py-10 text-center text-sm text-slate-600">{find ? "Nada encontrado." : tab === "doubt" ? "Nenhuma dúvida. O robô decidiu tudo." : tab === "words" ? "Nenhuma palavra cadastrada." : "O robô ainda não bloqueou nada."}</p>}
        </div></div>
        <p className="text-[13.5px] text-slate-600">{tab === "doubt" ? "Aqui o robô não bloqueia: espera você decidir." : tab === "words" ? "A palavra precisa aparecer inteira: RAMP não bloqueia TRAMPOLIM." : "O que você liberar volta para as listas e o robô nunca mais bloqueia."}</p>
      </div></div></div>, document.body);
}
