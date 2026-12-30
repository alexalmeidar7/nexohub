import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Database, Loader2, Monitor, X } from "lucide-react";
import { toast } from "sonner";
import OnlineSection, { lastUse } from "./OnlineSection";
import { Avatar, Field, Link, Main, PasswordField, type StationPc } from "./access/parts";
import { accessMessage, TEAM_FIXED, TEAM_MODULES, TEAM_NAMES, TEAM_PROGRAMS, type TeamCard, type TeamList, type TeamProfile } from "@/lib/teamAccess";

type Desktop = NonNullable<Window["houseMixDesktop"]>;
const asTyped = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");
const copy = (text: string, done: string) => void navigator.clipboard.writeText(text).then(() => toast.success(done), () => toast.error("Não foi possível copiar."));
// In the order of the day: who sells and answers, who is on air, the programs of the studio.
const ORDER: TeamProfile[] = ["recepcao", "producao", "comercial", "opec", "locutor", "vmix", "player"];

/** Offline House Mix: "Equipe e acessos". One password for each function, and who is connected to the principal. */
export default function TeamAccessSection({ team, link, scrollHere = false }: { scrollHere?: boolean; team: NonNullable<Desktop["teamAccess"]>; link?: Desktop["stationLink"] }) {
  const [list, setList] = useState<TeamList | null>(null), [computers, setComputers] = useState<StationPc[]>([]), [owner, setOwner] = useState("");
  const [failed, setFailed] = useState(false), [open, setOpen] = useState(true), [busy, setBusy] = useState("");
  const [picked, setPicked] = useState<TeamProfile | "radio">("recepcao"), [choosing, setChoosing] = useState<TeamCard | null>(null), [changing, setChanging] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scrollHere && list) section.current?.scrollIntoView({ block: "start" }); }, [scrollHere, Boolean(list)]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    try { const [value, all] = await Promise.all([team({ op: "list" }), team({ op: "computers" })]); setList(value as TeamList); setComputers((all as { computers: StationPc[] }).computers); setFailed(false); } catch { setFailed(true); }
  }, [team]);
  useEffect(() => {
    void reload();
    void team({ op: "network" }).then(value => setOpen((value as { open: boolean }).open), () => {});
    void window.houseMixDesktop?.localAccount?.("status").then(value => setOwner(value.email ?? ""), () => {});
    const timer = window.setInterval(() => void reload(), 6_000);
    return () => window.clearInterval(timer);
  }, [reload, team]);
  const act = async (name: string, value: Parameters<typeof team>[0], done: string) => {
    setBusy(name);
    try { if (await team(value) !== false) { await reload(); if (done) toast.success(done); return true; } }
    catch (reason) { toast.error(String(reason).includes("network_public") ? "A rede continua marcada como pública no Windows. Marque como particular para ligar outros computadores." : "Não foi possível concluir. Tente de novo."); }
    finally { setBusy(""); }
    return false;
  };
  if (failed && !list) return <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Não foi possível ler os acessos. Eles são gerenciados pelo dono, em um computador da rádio.</p>;
  if (!list) return <p role="status" className="text-sm text-slate-600">Lendo os acessos…</p>;
  const card = list.profiles.find(item => item.profile === picked), about = picked === "radio" ? { name: "Rádio inteira", about: "Dono e secundários" } : TEAM_NAMES[picked];
  const remove = async (pc: StationPc) => {
    if (pc.code.startsWith("S") && link) { setBusy("remove"); try { if (await link({ revoke: pc.id })) { await reload(); toast.success("Computador removido."); } } catch { toast.error("Remova este computador no principal."); } finally { setBusy(""); } }
    else await act("remove", { op: "remove", id: pc.id }, "Computador removido.");
  };
  const group = (title: string, items: StationPc[]) => items.length > 0 && <div key={title}><h3>{title}</h3>{items.map(pc => <div key={pc.id} className="acx-pc" title={pc.label}>
    {pc.person ? <Avatar person={pc.person} size={46}/> : <span className="acx-avatar" style={{ width: 46, height: 46, background: "#1f3f8a" }}>{pc.primary ? <Database size={23}/> : <Monitor size={23}/>}</span>}
    <div><strong>{pc.person?.name ?? (pc.primary ? "Computador principal" : pc.label)}{pc.mine ? " (este)" : ""}</strong><span>{[pc.code, pc.profile && !["locutor", "vmix", "player"].includes(pc.profile) ? TEAM_NAMES[pc.profile as TeamProfile].name : "", pc.place || (pc.person ? pc.label : "")].filter(Boolean).join(", ")}</span>
      <span style={{ display: "flex", flexWrap: "wrap", gap: "0 16px" }}><Link disabled={Boolean(busy)} aria-pressed={pc.asks} style={{ minHeight: 28, fontSize: 13 }} onClick={() => void act("asks", { op: "person", do: "asks", id: pc.id, asks: !pc.asks }, pc.asks ? "Este computador abre sem pedir a senha." : "Este computador pede a senha ao abrir.")}>{pc.asks ? "Pede a senha ao abrir" : "Abre sem pedir a senha"}</Link>
        {!pc.primary && !pc.mine && <Link disabled={Boolean(busy)} style={{ minHeight: 28, fontSize: 13 }} onClick={() => void remove(pc)}>Remover</Link>}</span></div>
    <em data-on={pc.online ? "" : undefined}>{pc.online ? "Ligado" : pc.outside ? lastUse((pc as StationPc & { used?: string }).used) : "Desligado"}</em></div>)}</div>;
  const only = (...profiles: string[]) => computers.filter(pc => !pc.primary && pc.profile && profiles.includes(pc.profile));

  return <div className="space-y-8 text-[#0a2540]">
    {!open && <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-5 py-4 text-sm text-amber-950">
      <p className="min-w-[240px] flex-1">A rede da rádio ainda está fechada neste computador. Abra uma vez para os outros computadores encontrarem o principal.</p>
      <button type="button" disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-full bg-[#0055ff] px-5 py-2.5 text-[13px] font-bold text-white disabled:opacity-50"
        onClick={() => void act("network", { op: "network", open: true }, "Rede da rádio aberta.").then(ok => { if (ok) setOpen(true); })}>
        {busy === "network" && <Loader2 size={15} className="animate-spin"/>}Abrir a rede da rádio</button></div>}
    <div ref={section} data-nexo-skip="" className="acx acx-team scroll-mt-4"><section aria-label="Equipe e acessos"><h2>Equipe e acessos</h2><p>Toque em quem vai usar. A senha certa aparece ao lado.</p>
      <div className="acx-functions">{(["radio", ...ORDER] as const).map(key => { const item = key === "radio" ? { name: "Rádio inteira", about: "Dono e secundários" } : TEAM_NAMES[key]; return <button key={key} data-nexo-skip="" type="button" className="acx-function" aria-pressed={picked === key} onClick={() => setPicked(key)}><b>{item.name}</b>{item.about}</button>; })}</div></section>
      <aside aria-live="polite"><h2>{about.name}</h2><p>Instalar: {picked === "radio" ? "House Mix Desktop" : TEAM_PROGRAMS[picked]}</p>
        <div className="acx-paper"><div><small>E-mail</small><b>{card?.email ?? owner}</b></div><div><small>Senha</small><b data-big="">{card?.password ?? "Só o dono sabe"}</b></div></div>
        <button data-nexo-skip="" type="button" className="acx-white" onClick={() => card ? copy(accessMessage(card), "Acesso copiado, com a senha. Mande só para quem vai usar.") : copy(accessMessage(null, owner), "Acesso copiado. A senha da rádio não vai na mensagem.")}>Copiar acesso</button>
        <div className="acx-two"><Link disabled={Boolean(busy)} onClick={() => setChanging(true)}>Trocar a senha</Link>{card && !TEAM_FIXED.has(card.profile) && <Link onClick={() => setChoosing(card)}>O que pode abrir</Link>}</div></aside></div>
    <div data-nexo-skip="" className="acx acx-team"><section aria-label="Computadores da rádio"><h2>Computadores da rádio</h2><p>Quem está ligado ao principal agora.</p><div className="acx-groups">
      {group("Principal", computers.filter(pc => pc.primary))}{group("Secundários", computers.filter(pc => pc.code.startsWith("S")))}{group("Equipe no House Mix", only("recepcao", "producao", "comercial", "opec"))}{group("Locutor", only("locutor"))}{group("vMix Control", only("vmix"))}{group("Player", only("player"))}{group("Dono, de fora da rádio", computers.filter(pc => pc.code.startsWith("F")))}</div>
      <p className="acx-sub" style={{ fontSize: 15, marginTop: 22 }}>Para ligar outro computador, instale o House Mix nele e entre com o e-mail e a senha de quem vai usar. Ele encontra o principal sozinho.</p>
      {link && computers.some(pc => pc.mine && !pc.primary) && <Link onClick={() => void link("unlink").catch(() => toast.error("Não foi possível concluir. Tente de novo."))}>Desligar este computador do principal</Link>}</section></div>
    <OnlineSection list={list} busy={busy} act={act}/>
    {changing && <ChangePassword card={card ?? null} name={about.name} onClose={() => setChanging(false)} onSave={async value => { await team(card ? { op: "password", profile: card.profile, password: value.password } : { op: "password", profile: "radio", ...value }); await reload(); toast.success("Senha trocada. Quem já está ligado continua aberto."); setChanging(false); }}/>}
    {choosing && <ChooseModules card={choosing} onClose={() => setChoosing(null)} onSave={async modules => { if (await act("modules", { op: "modules", profile: choosing.profile, modules }, "Funções salvas.")) setChoosing(null); }}/>}
  </div>;
}
/** The password of a function is seen and chosen by the owner; the one of the whole station only changes with the current one. */
function ChangePassword({ card, name, onClose, onSave }: { card: TeamCard | null; name: string; onClose: () => void; onSave: (value: { password: string; current: string }) => Promise<void> }) {
  const [password, setPassword] = useState(""), [again, setAgain] = useState(""), [current, setCurrent] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const letters = password.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").length;
  const problem = card ? letters < 8 ? "Use pelo menos 8 letras ou números." : "" : password.length < 10 ? "Use pelo menos 10 caracteres." : password !== again ? "As duas senhas não são iguais." : "";
  const save = async (event: React.FormEvent) => { event.preventDefault(); if (busy) return; if (problem) { setError(problem); return; } setBusy(true); setError(""); try { await onSave({ password, current }); } catch (reason) { setError(/wrong_current/.test(String(reason)) ? "A senha atual não confere." : /locked/.test(String(reason)) ? "Muitas tentativas. Aguarde 10 minutos." : "Não foi possível trocar. Tente de novo."); setBusy(false); } };
  return createPortal(<div data-nexo-skip="" className="acx fixed inset-0 grid place-items-center p-6" style={{ zIndex: 10000, background: "#000000b8" }} role="dialog" aria-modal="true" aria-label={`Trocar a senha, ${name}`} onKeyDown={event => { if (event.key === "Escape" && !busy) onClose(); }}>
    <form className="acx-card" style={{ display: "grid", gap: 20, width: "min(480px, 100%)", padding: 32 }} onSubmit={save}><h2 style={{ fontSize: 24, fontWeight: 800 }}>Trocar a senha, {name}</h2><p style={{ fontSize: 15, lineHeight: 1.45, color: "#cfddfb" }}>Quem já está ligado continua aberto. A senha nova vale para entrar de novo e para computadores novos.</p>
      {card ? <Field label="Senha nova" autoFocus maxLength={40} placeholder={card.password} value={password} onChange={event => setPassword(event.target.value)}/> : <><PasswordField label="Senha atual" autoFocus value={current} onChange={event => setCurrent(event.target.value)}/><PasswordField label="Senha nova" value={password} onChange={event => setPassword(event.target.value)}/><PasswordField label="Repita a senha nova" value={again} onChange={event => setAgain(event.target.value)}/></>}
      {error && <p role="alert" className="acx-error">{error}</p>}<div className="acx-foot"><Link disabled={busy} onClick={onClose}>Cancelar</Link><Main type="submit" busy={busy}>Salvar</Main></div></form></div>, document.body);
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
