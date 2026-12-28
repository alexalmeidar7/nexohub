import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BriefcaseBusiness, Check, Clapperboard, Headphones, ListChecks, Loader2, Mic, Smartphone, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import LocalStationComputers from "./LocalStationComputers";
import { accessMessage, TEAM_MODULES, TEAM_NAMES, teamSummary, type TeamCard, type TeamList, type TeamProfile } from "@/lib/teamAccess";

const ICONS: Record<TeamProfile, LucideIcon> = { locutor: Mic, recepcao: Headphones, producao: Clapperboard, comercial: BriefcaseBusiness, opec: ListChecks };
type Desktop = NonNullable<Window["houseMixDesktop"]>;
const asTyped = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");
const painted = (color: string) => (element: HTMLElement | null) => element?.style.setProperty("background", color, "important");
const copy = (text: string, done: string) => void navigator.clipboard.writeText(text).then(() => toast.success(done), () => toast.error("Não foi possível copiar."));

/** Offline House Mix: the station's computers and the ready-made team accesses, each with its short key. */
export default function TeamAccessSection({ team, link, scrollHere = false }: { scrollHere?: boolean; team: NonNullable<Desktop["teamAccess"]>; link?: Desktop["stationLink"] }) {
  const [list, setList] = useState<TeamList | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState("");
  const [choosing, setChoosing] = useState<TeamCard | null>(null);
  const section = useRef<HTMLElement>(null);
  useEffect(() => { if (scrollHere && list) section.current?.scrollIntoView({ block: "start" }); }, [scrollHere, Boolean(list)]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => team({ op: "list" }).then(value => { setList(value as TeamList); setFailed(false); }, () => setFailed(true)), [team]);
  useEffect(() => {
    void reload();
    void team({ op: "network" }).then(value => setOpen((value as { open: boolean }).open), () => {});
    const timer = window.setInterval(() => void reload(), 15_000);
    return () => window.clearInterval(timer);
  }, [reload, team]);
  const act = async (name: string, value: Parameters<typeof team>[0], done: string) => {
    setBusy(name);
    try { if (await team(value) !== false) { await reload(); toast.success(done); return true; } }
    catch (reason) { toast.error(String(reason).includes("network_public") ? "A rede continua marcada como pública no Windows. Marque como particular para ligar outros computadores." : "Não foi possível concluir. Tente de novo."); }
    finally { setBusy(""); }
    return false;
  };
  const link2 = "text-[13px] font-bold text-[#0055ff] hover:text-[#003fc0] disabled:opacity-40";
  return <div className="space-y-8 text-[#0a2540]">
    {link && <section><h3 ref={asTyped} className="scroll-mt-4 text-lg font-extrabold">Computadores da rádio</h3><p className="mb-4 text-sm text-slate-600">Usam o mesmo login da rádio e veem tudo.</p><LocalStationComputers link={link}/></section>}
    <section aria-label="Acesso de equipe" ref={section} className="scroll-mt-4">
      <h3 ref={asTyped} className="scroll-mt-4 text-lg font-extrabold">Acesso de equipe</h3>
      <p className="mb-4 text-sm text-slate-600">Os acessos já vêm prontos. Copie e mande para quem vai usar. A chave só é pedida na primeira vez, em cada computador.</p>
      {!open && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-5 py-4 text-sm text-amber-950">
        <p className="min-w-[240px] flex-1">A rede da rádio ainda está fechada neste computador. Abra uma vez para os computadores da equipe encontrarem o principal.</p>
        <button type="button" disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-full bg-[#0055ff] px-5 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
          onClick={() => void act("network", { op: "network", open: true }, "Rede da rádio aberta.").then(ok => { if (ok) setOpen(true); })}>
          {busy === "network" && <Loader2 size={15} className="animate-spin"/>}Abrir a rede da rádio</button></div>}
      {failed && !list && <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Não foi possível ler os acessos. Eles são gerenciados pelo dono, em um computador da rádio.</p>}
      <div className="grid gap-4 lg:grid-cols-2">{list?.profiles.map(card => {
        const about = TEAM_NAMES[card.profile], Icon = ICONS[card.profile], linked = card.computers.length;
        return <article key={card.profile} className="flex flex-col rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(10,37,64,.10)]" aria-label={about.name}>
          <header className="mb-3 flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white" ref={painted(about.color)}><Icon size={21} color="#fff" className="!text-white" style={{ stroke: "#fff" }}/></span>
            <div className="min-w-0 flex-1"><strong className="block text-[17px] font-extrabold leading-tight">{about.name}</strong><span className="text-[13px] text-slate-600">{about.about}</span></div>
            <span className={"text-right text-[13px] font-semibold " + (linked ? "text-emerald-700" : "text-slate-500")}>{linked ? `${linked} ${linked === 1 ? "computador ligado" : "computadores ligados"}` : "Ainda não usado"}</span>
          </header>
          <Row name="E-mail" value={<b ref={asTyped} className="truncate text-[14px] font-bold" title={card.email}>{card.email}</b>}><button type="button" ref={asTyped} className={link2} onClick={() => copy(card.email, "E-mail copiado.")}>Copiar</button></Row>
          <Row name="Senha" value={<b className="text-[14px] font-bold">A mesma da rádio</b>}/>
          <Row name="Chave" value={<b className="text-[18px] font-extrabold tracking-[2px] text-[#0055ff]">{card.key}</b>}>
            <button type="button" ref={asTyped} className={link2} onClick={() => copy(card.key, "Chave copiada.")}>Copiar</button>
            <button type="button" ref={asTyped} disabled={Boolean(busy)} className={link2} onClick={() => void act("key", { op: "key", profile: card.profile }, "Chave nova pronta.")}>Gerar outra</button></Row>
          <p className="flex-1 border-t border-slate-200 py-3 text-[13px] text-slate-700"><b>Pode usar:</b> {teamSummary(card.modules)}</p>
          {linked > 0 && <ul className="mb-3 space-y-1.5">{card.computers.map(item => <li key={item.id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[13px]">
            <span className={"h-2 w-2 shrink-0 rounded-full " + (item.online ? "bg-emerald-600" : "bg-slate-300")}/><span className="min-w-0 flex-1 truncate font-semibold">{item.label}</span>
            <span className="text-slate-500">{item.online ? "ligado agora" : "desligado"}</span>
            <button type="button" ref={asTyped} disabled={Boolean(busy)} className={link2} onClick={() => void act("remove", { op: "remove", id: item.id }, "Computador removido.")}>Remover</button></li>)}</ul>}
          <footer className="flex flex-wrap gap-2.5">
            <button type="button" onClick={() => copy(accessMessage(card), "Acesso copiado. A senha não vai na mensagem.")} className="rounded-full bg-[#0055ff] px-5 py-2.5 text-[13px] font-bold text-white hover:bg-[#0049dd]">Copiar acesso completo</button>
            <button type="button" onClick={() => setChoosing(card)} className="rounded-full bg-[#eaf0fa] px-5 py-2.5 text-[13px] font-bold text-[#0a2540] hover:bg-[#dbe6f7]">Escolher funções</button></footer>
        </article>; })}</div>
    </section>
    {list && (list.onlineEnabled || list.devices.length > 0) && <section aria-label="House Mix online">
      <h3 ref={asTyped} className="scroll-mt-4 text-lg font-extrabold">House Mix online</h3><p className="mb-4 text-sm text-slate-600">Celulares e computadores de fora da rádio só entram depois que você autoriza.</p>
      {!list.devices.length && <p className="rounded-2xl bg-white p-5 text-sm text-slate-600">Nenhum aparelho pediu acesso ainda.</p>}
      <div className="space-y-2">{list.devices.map(item => <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white px-5 py-3.5">
        <Smartphone size={20} className="shrink-0 text-[#0055ff]"/><div className="min-w-[180px] flex-1"><strong className="block text-sm">{item.label}</strong><span ref={asTyped} className="text-[13px] text-slate-600">{item.email}</span></div>
        {item.waiting ? <button type="button" disabled={Boolean(busy)} onClick={() => void act("approve", { op: "approve", id: item.id }, "Aparelho autorizado.")} className="rounded-full bg-[#0055ff] px-5 py-2 text-[13px] font-bold text-white">Autorizar</button> : <span className="text-[13px] font-semibold text-emerald-700">Autorizado</span>}
        <button type="button" ref={asTyped} disabled={Boolean(busy)} className={link2} onClick={() => void act("remove", { op: "remove", id: item.id }, "Aparelho removido.")}>{item.waiting ? "Recusar" : "Remover"}</button></div>)}</div>
    </section>}
    {choosing && <ChooseModules card={choosing} onClose={() => setChoosing(null)} onSave={async modules => { if (await act("modules", { op: "modules", profile: choosing.profile, modules }, "Funções salvas.")) setChoosing(null); }}/>}
  </div>;
}
function Row({ name, value, children }: { name: string; value: React.ReactNode; children?: React.ReactNode }) {
  return <div className="flex min-h-[44px] items-center gap-3 border-t border-slate-200"><span className="w-[62px] shrink-0 text-[13px] text-slate-600">{name}</span><span className="flex min-w-0 flex-1">{value}</span><span className="flex shrink-0 gap-3.5">{children}</span></div>;
}
function ChooseModules({ card, onClose, onSave }: { card: TeamCard; onClose: () => void; onSave: (modules: string[]) => Promise<void> }) {
  const [picked, setPicked] = useState(() => new Set(card.modules)), [saving, setSaving] = useState(false);
  const toggle = (key: string) => setPicked(before => { const next = new Set(before); if (!next.delete(key)) next.add(key); return next; });
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [onClose]);
  return createPortal(<div role="dialog" aria-modal="true" aria-label={`Funções do acesso ${TEAM_NAMES[card.profile].name}`} className="fixed inset-0 z-[10000] grid place-items-center bg-[#050914]/70 p-6 text-[#0a2540]">
    <div className="flex max-h-full w-full max-w-3xl flex-col rounded-3xl bg-white">
      <header className="flex items-center gap-3 px-7 pb-3 pt-6"><h3 ref={asTyped} className="flex-1 text-xl font-extrabold">O que {TEAM_NAMES[card.profile].name} pode usar</h3><button type="button" aria-label="Fechar" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-slate-100"><X size={17}/></button></header>
      <div className="grid gap-x-8 gap-y-5 overflow-y-auto px-7 py-3 sm:grid-cols-2">{TEAM_MODULES.map(group => <fieldset key={group.group}><legend className="mb-2 text-[13px] font-bold text-slate-600">{group.group}</legend>
        <div className="space-y-1">{group.items.map(([key, label]) => <label key={key} className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-sm font-semibold hover:bg-slate-50">
          <input type="checkbox" className="peer sr-only" checked={picked.has(key)} onChange={() => toggle(key)}/>
          <span aria-hidden className={"grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0055ff]/40 " + (picked.has(key) ? "border-[#0055ff] bg-[#0055ff] text-white" : "border-slate-300")}>{picked.has(key) && <Check size={13} strokeWidth={3.5}/>}</span>{label}</label>)}</div></fieldset>)}</div>
      <footer className="flex justify-end gap-3 px-7 pb-6 pt-4"><button type="button" onClick={onClose} className="rounded-full bg-[#eaf0fa] px-6 py-2.5 text-[13px] font-bold">Cancelar</button>
        <button type="button" disabled={saving} onClick={() => { setSaving(true); void onSave([...picked]).finally(() => setSaving(false)); }} className="rounded-full bg-[#0055ff] px-7 py-2.5 text-[13px] font-bold text-white disabled:opacity-50">Salvar</button></footer>
    </div></div>, document.body);
}
