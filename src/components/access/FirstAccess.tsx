import { useEffect, useRef, useState } from "react";
import { Database, HardDrive, Monitor, Power } from "lucide-react";
import OfflineEntry from "@/components/OfflineEntry";
import PairWorkstation from "@/components/PairWorkstation";
import { accessProblem } from "./messages";
import { Avatar, COLORS, Field, firstName, Link, LinkDraw, Logo, Main, Page, PasswordField, PersonFields, Row, Steps, type PeopleState, type PersonForm, type RowState, type StationPc } from "./parts";

type Desktop = NonNullable<Window["houseMixDesktop"]>;
type Disk = { drive: string; free: number; size: number; label: string };
type Secondary = PeopleState & { kind: "secondary"; computers: StationPc[] };
type Found = Secondary | { kind: "principal"; station: string; disks: Disk[]; drive: string | null; ready: boolean } | { kind: "missing"; computer: string } | { kind: "cancelled" };
type Progress = { operation?: string; phase?: string } | null;
const PHASES = ["prepare", "start-runtime", "source", "programs", "music", "verify", "verified", "active"];
const letter = (drive: string) => drive.replace(/[:\\/]+$/, "");

/** A House Mix with no station yet. The person only says who they are: the House Mix finds out if this is the principal or a secondary. */
export default function FirstAccess({ desktop }: { desktop: Desktop }) {
  const call = desktop.firstAccess!;
  const [screen, setScreen] = useState<"enter" | "principal" | "disk" | "preparing" | "ready" | "list" | "person" | "connected" | "missing" | "other">("enter");
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [forgot, setForgot] = useState(false);
  const [found, setFound] = useState<Found | null>(null), [drive, setDrive] = useState<string | null>(null), [progress, setProgress] = useState<Progress>(null), [network, setNetwork] = useState(true);
  const [person, setPerson] = useState<PersonForm>({ name: "", place: "", color: COLORS[0][1], photo: null });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo(0, 0); }, [screen]);
  const attempt = async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setError(""); try { await work(); } catch (reason) { setError(accessProblem(reason)); } finally { setBusy(false); } };
  const enter = () => attempt(async () => {
    const value = await call("enter", { email, password }) as Found; setFound(value);
    if (value.kind === "secondary") setScreen("list");
    else if (value.kind === "principal") { setDrive(value.drive); setScreen("principal"); }
    else if (value.kind === "missing") setScreen("missing");
  });
  const prepare = async () => {
    setScreen("preparing"); setError(""); setProgress(null); setBusy(true);
    try { const done = await call("prepare", { drive }) as { network: boolean }; setNetwork(done.network); setPassword(""); setScreen("ready"); }
    catch (reason) { setError(accessProblem(reason)); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (screen !== "preparing") return;
    const timer = window.setInterval(() => void call("progress").then(value => setProgress(value as Progress), () => {}), 1200);
    return () => window.clearInterval(timer);
  }, [screen, call]);
  // The principal may be starting: this screen goes on by itself as soon as it answers.
  useEffect(() => {
    if (screen !== "missing") return;
    const timer = window.setInterval(() => void call("enter", { email, password }).then(value => { const next = value as Found; if (next.kind === "secondary") { setFound(next); setScreen("list"); } }, () => {}), 15_000);
    return () => window.clearInterval(timer);
  }, [screen, call, email, password]);

  const station = found && "station" in found ? found.station : "", secondary = found?.kind === "secondary" ? found : null;
  const alert = error && <p role="alert" className="acx-error">{error}</p>;
  const wrap = (page: React.ReactNode) => <div ref={box} className="acx acx-full">{page}</div>;

  if (screen === "enter") return wrap(<div className="acx-split"><div className="acx-side"><Logo/><div><strong>Seu primeiro acesso leva uns 2 minutos.</strong><p>Você só faz isto uma vez neste computador.</p></div></div>
    <form className="acx-form" onSubmit={event => { event.preventDefault(); void enter(); }}><div><h1>Entre com o acesso da rádio</h1><p className="acx-sub">É o e-mail e a senha que a Nexo ou o responsável da rádio passou para você.</p></div>
      <Field label="E-mail" type="email" name="username" autoComplete="username" autoFocus required value={email} disabled={busy} onChange={event => setEmail(event.target.value)}/>
      <PasswordField name="password" autoComplete="current-password" required value={password} disabled={busy} onChange={event => setPassword(event.target.value)}/>
      {alert}{forgot && <p className="acx-sub">Se a rádio já usa o House Mix, o dono vê e troca as senhas da equipe no computador principal, em Configurações, Equipe e acessos. A senha da rádio, só a Nexo renova: chame no WhatsApp.</p>}
      <div className="acx-foot"><Link onClick={() => setForgot(value => !value)}>Esqueci a senha</Link><Main type="submit" busy={busy}>{busy ? "Procurando a rádio" : "Entrar"}</Main></div>
      <Link style={{ alignSelf: "flex-start", fontSize: 14 }} onClick={() => { setError(""); setScreen("other"); }}>Tenho um pacote ou um código da rádio</Link></form></div>);

  if (screen === "other") return wrap(<Page title="Outras formas de abrir a rádio" sub="Para recuperar uma rádio de uma cópia, ou ligar este computador com o código feito no principal." foot={<Link onClick={() => setScreen("enter")}>Voltar</Link>}>
    <div className="acx-cards"><div className="acx-card">Pacote da rádio<small>Carrega neste computador os dados de uma cópia.</small><OfflineEntry desktop={desktop}/></div><div className="acx-card">Código do principal<small>Liga este computador como secundário.</small><PairWorkstation desktop={desktop}/></div></div></Page>);

  if (screen === "principal" && found?.kind === "principal") return wrap(<Page top={<Steps now={2}/>} title={`Este vai ser o principal da ${station}`} sub="É o primeiro computador da rádio. Confira se é este mesmo antes de continuar."
    foot={<><Link onClick={() => { setScreen("missing"); }}>O principal é outro computador</Link><Main autoFocus onClick={() => setScreen("disk")}>Sim, é este</Main></>}>
    <div className="acx-cards"><div className="acx-card"><Database size={40} strokeWidth={1.6}/>Guarda os dados da rádio</div><div className="acx-card"><Power size={40} strokeWidth={1.6}/>Precisa ficar ligado</div><div className="acx-card"><Monitor size={40} strokeWidth={1.6}/>Os outros computadores se ligam nele</div></div></Page>);

  if (screen === "disk" && found?.kind === "principal") return wrap(<Page top={<Steps now={2}/>} title="Onde guardar os dados da rádio?" sub="O House Mix já escolheu o disco com mais espaço. Se estiver bom, é só continuar."
    foot={<><Link onClick={() => setScreen("principal")}>Voltar</Link><Main disabled={!found.ready || !found.disks.length} onClick={() => void prepare()}>Continuar</Main></>}>
    {found.ready && found.disks.length ? <div className="acx-cards">{found.disks.map(disk => <button key={disk.drive} type="button" className="acx-pick" aria-pressed={drive === disk.drive} onClick={() => setDrive(disk.drive)}><span>{disk.drive === found.drive ? "Escolhido para você" : "Também pode ser"}</span><b><HardDrive size={24} style={{ display: "inline", marginRight: 10, verticalAlign: "-3px" }}/>Disco {letter(disk.drive)}</b><span>{Math.floor(disk.free / 1024 ** 3).toLocaleString("pt-BR")} GB livres</span></button>)}</div>
      : <p role="alert" className="acx-error">{found.ready ? "Nenhum disco deste computador tem espaço livre para os dados da rádio. Libere espaço e entre de novo." : "Há uma instalação anterior do House Mix neste computador. Nada foi apagado. Chame a Nexo para conferir."}</p>}
    <div className="acx-card acx-foot"><div><strong style={{ fontSize: 17 }}>A rádio já usava o House Mix?</strong><p className="acx-sub" style={{ marginTop: 4 }}>Traga programas, clientes e músicas de uma cópia.</p></div><Link onClick={() => setScreen("other")}>Usar uma cópia</Link></div></Page>);

  if (screen === "preparing") {
    const at = PHASES.indexOf(progress?.phase ?? ""), active = progress?.operation === "activate" || progress?.phase === "active";
    const step = active ? 3 : at >= 2 ? 2 : at === 1 ? 1 : 0, rows = ["Criar o banco de dados", "Ligar o banco", "Preparar a rádio", "Abrir a rede para os outros computadores"];
    return wrap(<Page top={<Steps now={3}/>} title={error ? "A preparação parou" : "Preparando o computador principal"} sub={error ? "Nada foi apagado." : "Leva uns 2 minutos. Pode deixar aberto, ele termina sozinho."}
      foot={error ? <><Link onClick={() => { setError(""); setScreen("disk"); }}>Voltar</Link><Main onClick={() => void prepare()}>Tentar de novo</Main></> : <p className="acx-sub" style={{ fontSize: 15 }}>Não desligue o computador agora.</p>}>
      <div className="acx-bar"><i style={{ width: `${8 + step * 26}%` }}/></div><div role="status">{rows.map((name, index) => <Row key={name} state={index < step ? "ok" : index === step ? error ? "bad" : "now" : "wait" as RowState} says={error && index === step ? "Parou aqui" : undefined}>{name}</Row>)}</div>{alert}</Page>);
  }
  if (screen === "ready") return wrap(<Page top={<Steps now={4}/>} title={`Este é o principal da ${station}`} sub="Deixe este computador ligado enquanto a rádio usa o House Mix." foot={<><span/><Main autoFocus busy={busy} onClick={() => attempt(async () => { await call("finish"); })}>Abrir o House Mix</Main></>}>
    <div className="acx-card"><strong style={{ fontSize: 19 }}>Vai usar em outro computador?</strong><p className="acx-sub">Instale o House Mix lá e entre com o mesmo e-mail e senha. Ele encontra este principal sozinho.</p></div>
    {!network && <p className="acx-error">O Windows ainda não liberou a rede para os outros computadores. Quando for ligar o próximo, abra Configurações, Equipe e acessos, e clique em Abrir a rede da rádio.</p>}{alert}</Page>);

  if (screen === "list" && secondary) return wrap(<Page top={<Steps now={2}/>} title={`Encontramos a ${station}`} sub="Este computador vai usar os dados do principal. Quem já está ligado:" foot={<><span/><Main autoFocus onClick={() => { const mine = secondary.mine; setPerson(value => ({ ...value, color: COLORS[secondary.computers.length % COLORS.length][1], place: value.place || mine?.place || "" })); setScreen("person"); }}>Continuar</Main></>}>
    <div className="acx-list">{secondary.computers.filter(pc => !pc.outside && pc.id !== secondary.mine?.id).map(pc => <div key={pc.id} className="acx-pc">{pc.primary || !pc.person ? <span className="acx-avatar" style={{ width: 48, height: 48, background: "#1f3f8a" }}>{pc.primary ? <Database size={24}/> : <Monitor size={24}/>}</span> : <Avatar person={pc.person}/>}<div><strong>{pc.primary ? "Computador principal" : pc.person?.name ?? pc.label}</strong><span>{pc.place || (pc.primary ? "" : pc.person ? pc.label : "")}</span></div><em data-on={pc.online ? "" : undefined}>{pc.online ? "Ligado" : "Desligado"}</em></div>)}
      <div className="acx-pc" data-new=""><span className="acx-avatar" style={{ width: 48, height: 48, border: "2px dashed #a9c6ff" }}><Monitor size={22}/></span><div><strong>Este computador</strong><span>Falta só dizer quem usa</span></div><em>Novo</em></div></div></Page>);
  if (screen === "person" && secondary) return wrap(<Page top={<Steps now={2}/>} title="Quem usa este computador?" sub="É assim que a equipe vai ver você." foot={<><Link onClick={() => setScreen("list")}>Voltar</Link><Main busy={busy} disabled={!person.name.trim()} onClick={() => attempt(async () => { setFound({ ...await call("person", { do: "save", ...person }) as Omit<Secondary, "kind">, kind: "secondary" }); setScreen("connected"); })}>Conectar</Main></>}>
    <PersonFields value={person} onChange={setPerson}/>{alert}</Page>);
  if (screen === "connected" && secondary) return wrap(<Page top={<Steps now={3}/>} title={`Tudo ligado, ${firstName(person.name)}`} sub={`Este computador já usa os dados da ${station}.`} foot={<><span/><Main autoFocus busy={busy} onClick={() => attempt(async () => { await call("finish"); })}>Abrir o House Mix</Main></>}>
    <LinkDraw me={<><Avatar person={person} size={96}/>{firstName(person.name)}</>} place={person.place} principal={secondary.principal?.place || station}/><div><Row state="ok">Computador principal encontrado</Row><Row state="ok">Banco de dados respondendo</Row><Row state="ok">Dados da rádio liberados para este computador</Row></div>{alert}</Page>);

  const other = found?.kind === "missing" ? found.computer : "";
  return wrap(<Page top={<Steps now={3}/>} title="O computador principal não respondeu" sub="Confira estes três pontos. Assim que ele responder, esta tela continua sozinha." foot={<><Link onClick={() => { setError(""); setScreen("enter"); }}>Voltar</Link><Main busy={busy} onClick={() => void enter()}>Tentar de novo</Main></>}>
    <LinkDraw bad me={<span className="acx-db" style={{ background: "#1a2747" }}><Monitor size={44} strokeWidth={1.6}/></span>} place="Este computador" principal={other}/>
    <div className="acx-cards"><div className="acx-card">Está ligado?<small>{other ? `O principal é o ${other}. Ele` : "O computador principal"} precisa estar ligado.</small></div><div className="acx-card">House Mix aberto?<small>Abra o House Mix no principal.</small></div><div className="acx-card">Mesma internet?<small>Os dois precisam usar a rede da rádio.</small></div></div>
    <p className="acx-sub" style={{ fontSize: 15 }}>Está fora da rádio? Use o House Mix Online, em housemix.nexobrasil.net. O principal queimou ou foi trocado? Chame a Nexo para liberar outro.</p>{alert}</Page>);
}
