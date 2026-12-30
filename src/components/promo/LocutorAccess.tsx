import { useEffect, useState } from "react";
import { MonitorPlay, MonitorSmartphone, Mic, SlidersHorizontal } from "lucide-react";
import { isTeamEmail, teamJoinMessage } from "@/lib/teamAccess";
import { COLORS, Field, Link, Main, PasswordField, PersonFields, type PeopleState, type PersonForm } from "@/components/access/parts";
import { getLocutorNews, type AccessNews, type LocalLocutorRequest, type LocalLocutorSession, type LocalLocutorStatus } from "@/lib/localLocutor";

const loginMessage = (reason: unknown) => {
  const text = String((reason as Error)?.message ?? reason);
  if (text.includes("local_login_locked")) return "Muitas tentativas com a senha errada. Aguarde 5 minutos e tente de novo.";
  if (text.includes("team_other_access")) return "Este computador foi ligado com o acesso de outra função. Entre com o e-mail dela.";
  if (/invalid_credentials|invalid_local_credentials/.test(text)) return "A senha não confere. Confira no computador principal, em Configurações, Equipe e acessos.";
  if (text.includes("invalid_device_credentials")) return "Este computador foi removido no principal. Use \"Trocar de rádio\" e entre de novo.";
  return "Não encontrei o computador principal. Confira se ele está ligado, com o House Mix aberto e com internet.";
};
export type AccessProgram = { title: string; profile: "locutor" | "vmix" | "player"; stationEmail?: boolean; onNews?: (listen: (news: AccessNews) => void) => () => void };
const LOCUTOR: AccessProgram = { title: "House Mix Locutor", profile: "locutor", onNews: listen => getLocutorNews()?.(listen) ?? (() => {}) };

const LOOK = { locutor: { Icon: Mic, short: "Locutor", phrase: "O estúdio pronto para quem está no ar.", name: "Estúdio", place: "Estúdio" }, vmix: { Icon: SlidersHorizontal, short: "vMix Control", phrase: "A mesa de corte em qualquer computador.", name: "Mesa de corte", place: "Técnica" }, player: { Icon: MonitorPlay, short: "Player", phrase: "A programação da rádio na tela.", name: "Tela do Player", place: "Recepção" } };

/** The separate programs: only e-mail and password. Inside the station the principal is found by itself; outside, the owner
 *  authorizes the computer once. */
export default function LocutorAccess({ request, status, onStatus, onEnter, program = LOCUTOR }: { program?: AccessProgram; request: LocalLocutorRequest; status: LocalLocutorStatus; onStatus: (value: LocalLocutorStatus) => void; onEnter: (value: LocalLocutorSession) => void }) {
  const first = status.state !== "paired", look = LOOK[program.profile];
  const [email, setEmail] = useState(status.email ?? ""), [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null), [opened, setOpened] = useState<LocalLocutorSession | null>(null);
  const [person, setPerson] = useState<PersonForm>({ name: look.name, place: look.place, color: COLORS[4][1], photo: null });
  useEffect(() => program.onNews?.(news => { if ("waiting" in news) setWaiting(news.waiting ? news.waiting.station || "rádio" : null); }), [program]);
  // The first time, how this computer appears for the team. A principal of an earlier version does not know this: it just opens.
  const enter = async (session: LocalLocutorSession, ask: boolean) => {
    const people = ask ? await (request("people" as never) as Promise<PeopleState>).catch(() => null) : null;
    if (people?.mine && !people.mine.known) { setWaiting(null); setOpened(session); } else onEnter(session);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (first && !program.stationEmail && !isTeamEmail(email)) { setError("O Locutor abre com o acesso dele, como locutor.suaradio@housemix.net. Está no computador principal, em Configurações, Equipe e acessos."); return; }
    setBusy(true); setError("");
    try {
      if (first) {
        // Closing the window here loses nothing: the computer is already linked and only the password is asked next.
        let way: unknown;
        try { way = await request("join", { email, password }); if (!way) return; } catch (reason) { if (!/remote_cancelled/.test(String(reason))) setError(teamJoinMessage(reason)); return; }
        // Authorized from outside: already signed in.
        if (way === "internet") { try { await enter(await request("resume") as LocalLocutorSession, true); } catch (reason) { onStatus({ state: "paired", canPair: true, email }); setError(loginMessage(reason)); } return; }
      }
      try { await enter(await request("login", { email, password }) as LocalLocutorSession, first); } catch (reason) { if (first) onStatus({ state: "paired", canPair: true, email }); setError(loginMessage(reason)); }
    } finally { setBusy(false); }
  };
  const brand = <div style={{ display: "flex", alignItems: "center", gap: 14 }}><span className="acx-avatar" style={{ width: 48, height: 48, borderRadius: 14, background: "#0055ff" }}><look.Icon size={26}/></span><span style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.15 }}><small style={{ display: "block", fontSize: 14, fontWeight: 600, color: "#cfddfb" }}>House Mix</small>{look.short}</span></div>;
  const alert = error && <p role="alert" className="acx-error">{error}</p>;
  if (opened) return <main className="acx acx-full"><div className="acx-page"><div className="acx-top">{brand}<span className="acx-live">Ligado ao principal</span></div><div className="acx-body"><div><h1>Como este computador aparece para a equipe?</h1><p className="acx-sub">O responsável da rádio vê este nome na lista de computadores ligados.</p></div><PersonFields value={person} onChange={setPerson}/>{alert}</div>
    <div className="acx-foot"><Link disabled={busy} onClick={() => { void request("person" as never, { do: "later" }).catch(() => {}); onEnter(opened); }}>Agora não</Link><Main busy={busy} disabled={!person.name.trim()} onClick={() => { setBusy(true); request("person" as never, { do: "save", ...person }).then(() => onEnter(opened), () => { setBusy(false); setError("Não consegui salvar agora. Tente de novo, ou deixe para depois."); }); }}>Abrir o {look.short}</Main></div></div></main>;
  if (waiting) return <main className="acx acx-full"><div role="status" className="acx-hello"><MonitorSmartphone size={64} strokeWidth={1.4} color="#5b93ff"/><h1>Aguardando a {waiting} autorizar</h1>
    <p>Este computador está fora da rede da rádio. No computador principal, abra Configurações, Equipe e acessos, e autorize este aparelho.</p><p>É só na primeira vez. Abre sozinho quando for liberado.</p>
    <Link onClick={() => { void request("join-cancel").catch(() => {}); setWaiting(null); }}>Cancelar</Link></div></main>;
  return <main className="acx acx-full"><div className="acx-split"><div className="acx-side">{brand}<div><strong>{look.phrase}</strong><p>{first ? "Você só faz isto uma vez neste computador." : "Este computador já está ligado à rádio."}</p></div></div>
    <form onSubmit={submit} className="acx-form"><div><h1>{first ? "Entre com o acesso deste módulo" : "Digite a senha para abrir"}</h1><p className="acx-sub">Está na mensagem que o responsável da rádio mandou.</p></div>
      {status.state === "blocked" ? <p role="alert" className="acx-error">O acesso guardado neste computador não pôde ser lido. Feche e abra o programa. Se continuar, use “Trocar de rádio”.</p> : <>
        <Field id="loc-email" label="E-mail" type="email" autoComplete="username" placeholder={`${program.profile}.suaradio@housemix.net`} value={email} disabled={busy} onChange={event => setEmail(event.target.value)} required/>
        <PasswordField id="loc-pass" autoComplete="current-password" value={password} disabled={busy} onChange={event => setPassword(event.target.value)} required/>{alert}</>}
      <div className="acx-foot">{status.state === "blocked" || !first ? <Link disabled={busy} onClick={() => void request("forget").then(done => { if (done) { setError(""); onStatus({ state: "unpaired", canPair: true }); } }, () => setError("Não foi possível trocar agora. Feche e abra o programa."))}>Trocar de rádio</Link> : <span/>}
        {status.state !== "blocked" && <Main type="submit" busy={busy}>{busy ? first ? "Procurando a rádio" : "Entrando" : "Entrar"}</Main>}</div></form></div></main>;
}
