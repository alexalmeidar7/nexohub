import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, ImagePlus, Instagram, Loader2, MessageCircle, Youtube } from "lucide-react";
import { toast } from "sonner";
import { localStationRequest } from "@/lib/localSupabase";
import { confirmDialog } from "@/lib/confirmDialog";

type Account = { usuario: string; nome: string; foto: string; desde: string; vencida: boolean };
type Post = { id: string; tipo: "feed" | "story"; legenda: string; imagem: string; situacao: "enviando" | "publicado" | "falhou" | "conferir"; link: string; motivo: string; quando: string };
type State = { pronto: boolean; conta: Account | null; envios: Post[] };
const call = <T,>(value: Record<string, unknown>) => (localStationRequest() as unknown as (operation: string, value: unknown) => Promise<T>)("social", value);
const REASONS: Record<string, string> = { reconectar: "A permissão venceu. Conecte o Instagram de novo.", permissao: "O Instagram não deixou publicar com esta conta.", limite: "O limite de publicações do Instagram foi atingido. Tente amanhã.", imagem: "O Instagram não aceitou esta imagem.", instagram: "O Instagram recusou a publicação. Tente de novo." };
export function socialMessage(problem: unknown) {
  const text = String((problem as Error)?.message ?? problem);
  if (text.includes("social_forbidden")) return "Este acesso não pode mexer nas redes sociais.";
  if (text.includes("social_offline")) return "Sem internet no computador principal. Tente de novo quando voltar.";
  if (text.includes("social_station")) return "Esta rádio ainda não está autorizada no site da Nexo.";
  if (text.includes("instagram_sem_chave")) return "A Nexo ainda está ligando o Instagram. Assim que ficar pronto, o botão funciona aqui.";
  if (text.includes("instagram_desconectado")) return "Conecte o Instagram antes de publicar.";
  if (/imagem_invalida|image_missing/.test(text)) return "Use uma foto JPG ou PNG com pelo menos 320 pixels de largura.";
  return "Não deu certo agora. Tente de novo em alguns minutos.";
}
const when = (value: string) => { const at = new Date(value); return Number.isNaN(at.getTime()) ? "" : `${at.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`; };
// The global field style takes the background away when the field is in use.
const field = (element: HTMLElement | null) => { element?.style.setProperty("background", "#eef1f7", "important"); element?.style.setProperty("border", "0", "important"); element?.style.setProperty("text-transform", "none", "important"); };
const asTyped = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");
const blue = "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#0055ff] px-6 text-[15px] font-bold text-white hover:bg-[#0049dd] disabled:opacity-50", soft = "inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#eef1f7] px-4 text-sm font-semibold text-[#12203c] hover:bg-[#e0e7f3] disabled:opacity-50";

/** Redes Sociais of the station: one button connects the account; then a photo goes to the feed or to the story. */
export default function StationSocial() {
  const [state, setState] = useState<State | null>(null), [problem, setProblem] = useState(""), [busy, setBusy] = useState(""), [waiting, setWaiting] = useState(false);
  const [file, setFile] = useState<{ blob: File; preview: string } | null>(null), [kind, setKind] = useState<"feed" | "story">("feed"), [caption, setCaption] = useState("");
  const live = useRef(true), input = useRef<HTMLInputElement>(null), before = useRef("");
  const read = useCallback(async () => { try { const next = await call<State>({ op: "state" }); if (live.current) { setState(next); setProblem(""); } return next; } catch (reason) { if (live.current) setProblem(socialMessage(reason)); return null; } }, []);
  useEffect(() => { live.current = true; void read(); return () => { live.current = false; }; }, [read]);
  // The person is in the page of Instagram: this screen changes by itself when the account arrives.
  useEffect(() => {
    if (!waiting) return;
    const until = Date.now() + 15 * 60_000, timer = setInterval(() => void read().then(next => {
      if (next?.conta && next.conta.desde !== before.current) { setWaiting(false); toast.success(`Instagram conectado: @${next.conta.usuario}`); } else if (Date.now() > until) setWaiting(false);
    }), 4000);
    return () => clearInterval(timer);
  }, [waiting, read]);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.preview); }, [file]);

  const act = async (name: string, work: () => Promise<void>) => { if (busy) return; setBusy(name); try { await work(); } catch (reason) { toast.error(socialMessage(reason)); } finally { if (live.current) setBusy(""); } };
  const connect = () => act("connect", async () => { const { url } = await call<{ url: string }>({ op: "connect" }); before.current = state?.conta?.desde ?? ""; if (!await window.houseMixDesktop!.openExternal(url)) throw new Error("open"); setWaiting(true); });
  const disconnect = () => act("disconnect", async () => { if (!await confirmDialog({ title: "Desconectar o Instagram?", message: "O House Mix deixa de publicar nesta conta. O que já foi publicado continua lá.", confirmLabel: "Desconectar" })) return; setState(await call<State>({ op: "disconnect" })); });
  const publish = () => act("publish", async () => {
    if (!file || !state?.conta) return;
    if (!await confirmDialog({ title: `Publicar agora em @${state.conta.usuario}?`, message: kind === "story" ? "A foto entra nos stories da rádio." : "A foto entra no feed da rádio.", confirmLabel: "Publicar" })) return;
    const image = await (localStationRequest() as unknown as (operation: string, value: unknown) => Promise<string>)("commercial-upload", { domain: "promotions", bytes: new Uint8Array(await file.blob.arrayBuffer()), mime: file.blob.type });
    const result = await call<Pick<Post, "situacao" | "motivo">>({ op: "publish", id: crypto.randomUUID(), kind, caption: kind === "story" ? "" : caption, image });
    if (result.situacao === "publicado") { toast.success("Publicado no Instagram"); setFile(null); setCaption(""); }
    else if (result.situacao === "conferir") toast.warning("O Instagram não respondeu. Confira no perfil antes de publicar de novo.");
    else toast.error(REASONS[result.motivo] ?? REASONS.instagram);
    await read();
  });
  const pick = (chosen?: File) => { if (!chosen) return; if (!/^image\/(?:jpeg|png|webp)$/.test(chosen.type) || chosen.size > 8 * 1024 * 1024) { toast.error("Use uma foto JPG ou PNG de até 8 MB."); return; } setFile({ blob: chosen, preview: URL.createObjectURL(chosen) }); };
  const account = state?.conta;
  return <div className="space-y-4 text-[#12203c]" style={{ fontFamily: "Montserrat, sans-serif" }}>
    <section className="rounded-2xl bg-white p-6" aria-label="Instagram"><div className="flex flex-wrap items-center gap-4">
      {account?.foto ? <img src={account.foto} alt="" className="h-14 w-14 rounded-full object-cover" onError={event => { event.currentTarget.style.display = "none"; }}/> : <span className="grid h-14 w-14 place-items-center rounded-full bg-[#c32aa3] text-white"><Instagram size={28}/></span>}
      <div className="min-w-[220px] flex-1"><h2 ref={asTyped} className="text-lg font-bold">Instagram</h2><p className="text-sm font-medium text-[#4d5974]">{account ? <>Conectado em <b className="text-[#12203c]">@{account.usuario}</b></> : waiting ? "Termine na página do Instagram que abriu no navegador. Esta tela muda sozinha." : "Clique em conectar, entre na conta da rádio e permita."}</p></div>
      {account && !account.vencida ? <button type="button" ref={asTyped} className={soft} disabled={Boolean(busy)} onClick={() => void disconnect()}>Desconectar</button> :
        <button type="button" ref={asTyped} className={blue} disabled={Boolean(busy) || !state} onClick={() => void connect()}>{(busy === "connect" || waiting) && <Loader2 size={17} className="animate-spin"/>}{waiting ? "Abrir de novo" : account?.vencida ? "Conectar de novo" : "Conectar Instagram"}</button>}</div>
      {state && !state.pronto && <p role="status" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">{socialMessage("instagram_sem_chave")}</p>}
      {!state && !problem && <p role="status" className="mt-4 flex items-center gap-2 text-sm font-medium text-[#4d5974]"><Loader2 size={16} className="animate-spin"/>Consultando</p>}
      {problem && <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950"><p className="flex-1">{problem}</p><button type="button" className="underline" onClick={() => void read()}>Tentar de novo</button></div>}</section>
    {account && !account.vencida && <section className="grid gap-6 rounded-2xl bg-white p-6 md:grid-cols-[260px_1fr]" aria-label="Nova publicação">
      <button type="button" onClick={() => input.current?.click()} className={"grid w-full place-items-center overflow-hidden rounded-2xl bg-[#eef1f7] text-sm font-semibold hover:bg-[#e0e7f3] " + (kind === "story" ? "aspect-[9/16] max-h-[420px]" : "aspect-[4/5]")}>{file ? <img src={file.preview} alt="Foto escolhida" className="h-full w-full object-contain"/> : <span className="grid justify-items-center gap-2"><ImagePlus size={30}/>Escolher foto</span>}</button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => { pick(event.target.files?.[0]); event.target.value = ""; }}/>
      <div className="flex flex-col gap-4"><h2 ref={asTyped} className="text-lg font-bold">Nova publicação</h2>
        <div role="group" aria-label="Onde publicar" className="flex gap-2">{(["feed", "story"] as const).map(name => <button key={name} type="button" ref={asTyped} aria-pressed={kind === name} onClick={() => setKind(name)} className={"min-h-[42px] rounded-xl px-5 text-sm font-semibold " + (kind === name ? "bg-[#0055ff] text-white" : "bg-[#eef1f7]")}>{name === "feed" ? "Feed" : "Stories"}</button>)}</div>
        {kind === "feed" ? <label className="flex flex-1 flex-col text-sm font-semibold">Legenda<textarea ref={field} value={caption} maxLength={2200} rows={6} onChange={event => setCaption(event.target.value)} className="mt-1.5 w-full flex-1 rounded-xl border border-[#cbd4e6] bg-white p-3 text-[15px] font-medium text-[#12203c]"/></label> : <p className="text-sm font-medium text-[#4d5974]">Nos stories a foto vai sem legenda. O melhor tamanho é 1080 x 1920.</p>}
        <div><button type="button" ref={asTyped} className={blue} disabled={!file || Boolean(busy)} onClick={() => void publish()}>{busy === "publish" && <Loader2 size={17} className="animate-spin"/>}{busy === "publish" ? "Publicando" : "Publicar agora"}</button></div></div></section>}
    {state && state.envios.length > 0 && <section className="rounded-2xl bg-white p-6" aria-label="Últimas publicações"><h2 ref={asTyped} className="mb-3 text-lg font-bold">Últimas publicações</h2>{state.envios.map(post => <div key={post.id} className="flex items-center gap-4 border-t border-slate-200 py-3 first:border-0"><img src={post.imagem} alt="" className="h-14 w-14 rounded-lg object-cover"/>
      <div className="min-w-0 flex-1"><b className="block truncate text-sm">{post.legenda || (post.tipo === "story" ? "Story" : "Foto sem legenda")}</b><span className="text-[13px] font-medium text-[#4d5974]">{post.tipo === "story" ? "Stories" : "Feed"}, {when(post.quando)}, {post.situacao === "publicado" ? "publicado" : post.situacao === "falhou" ? REASONS[post.motivo] ?? REASONS.instagram : post.situacao === "conferir" ? "confira no perfil" : "enviando"}</span></div>
      {post.link && <button type="button" ref={asTyped} className={soft} onClick={() => void window.houseMixDesktop?.openExternal(post.link)}><ExternalLink size={15}/>Ver</button>}</div>)}</section>}
    <section className="grid gap-4 md:grid-cols-2" aria-label="Próximas contas">{[{ name: "YouTube", Icon: Youtube, color: "#d50000" }, { name: "WhatsApp", Icon: MessageCircle, color: "#128c4b" }].map(({ name, Icon, color }) => <div key={name} className="flex items-center gap-4 rounded-2xl bg-white p-5"><span className="grid h-12 w-12 place-items-center rounded-full text-white" style={{ background: color }}><Icon size={24}/></span><div><b className="block">{name}</b><span className="text-sm font-medium text-[#4d5974]">Chega em uma próxima versão, com o mesmo botão de conectar.</span></div></div>)}</section>
  </div>;
}
