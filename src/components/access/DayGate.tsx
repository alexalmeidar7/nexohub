import { useCallback, useEffect, useMemo, useState } from "react";
import { UserPlus } from "lucide-react";
import { accessProblem } from "./messages";
import { Avatar, COLORS, firstName, Link, Main, Page, PasswordField, PersonFields, type PeopleState, type PersonForm } from "./parts";

type Desktop = NonNullable<Window["houseMixDesktop"]>;
/** Asks for the screen of changing who is using this computer (menu of the user). */
export const SWITCH_PERSON = "housemix:switch-person";
const OPENED = "housemix:day-opened";

/** "Oi, Juliana": over the House Mix, which is already working below. The programs on air never wait for a click. */
export default function DayGate({ desktop, email, isPrincipal, access }: { desktop: Desktop; email: string; isPrincipal: boolean; access?: string }) {
  const team = desktop.teamAccess;
  const [state, setState] = useState<PeopleState | null>(null), [screen, setScreen] = useState<"" | "hello" | "name" | "switch" | "new">("");
  const [inside, setInside] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [password, setPassword] = useState(""), [chosen, setChosen] = useState("");
  const [person, setPerson] = useState<PersonForm>({ name: "", place: "", color: COLORS[4][1], photo: null });
  const load = useCallback(async () => { const value = await team!({ op: "people" }) as PeopleState; setState(value); return value; }, [team]);
  useEffect(() => {
    if (!team) return;
    let live = true;
    // Once each time the House Mix opens. A principal of an earlier version does not know this: nothing is asked.
    void load().then(value => {
      if (!live || !value.mine) return;
      const opened = sessionStorage.getItem(OPENED) === "1"; if (opened) return;
      if (!value.mine.known) { setPerson(old => ({ ...old, place: value.mine!.place })); setScreen("name"); }
      else if (value.mine.person || value.mine.asks) setScreen("hello");
      sessionStorage.setItem(OPENED, "1");
    }).catch(() => {});
    return () => { live = false; };
  }, [team, load]);
  useEffect(() => {
    const open = () => void load().then(value => { setError(""); setPassword(""); setChosen(value.mine?.person?.id ?? ""); setScreen("switch"); }).catch(() => {});
    window.addEventListener(SWITCH_PERSON, open); return () => window.removeEventListener(SWITCH_PERSON, open);
  }, [load]);
  const shown = Boolean(screen && state);
  // What is below keeps running, but nobody clicks or types in it.
  useEffect(() => { const app = document.querySelector<HTMLElement>("[data-app-shell]"); if (!app || !shown) return; app.inert = true; return () => { app.inert = false; }; }, [shown]);
  const mine = state?.mine, who = mine?.person ?? null, where = useMemo(() => [state?.station, access, mine?.place].filter(Boolean).join(", "), [state, access, mine]);
  if (!shown || !state || !mine) return null;
  const attempt = async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setError(""); try { await work(); } catch (reason) { setError(accessProblem(reason)); } finally { setBusy(false); } };
  const signIn = async () => { await desktop.localAccount!("sign-in", { email, password, remember: true }); setPassword(""); };
  const close = () => { window.dispatchEvent(new Event("housemix:person-changed")); setPassword(""); setError(""); setInside(true); setScreen(""); };
  const alert = error && <p role="alert" className="acx-error">{error}</p>, live = <span className="acx-live">{isPrincipal ? "Computador principal" : "Ligado ao principal"}</span>;
  const save = () => attempt(async () => { if (screen === "new") await signIn(); await team!({ op: "person", do: "save", ...person }); await load(); close(); });

  return <div className="acx acx-full" role="dialog" aria-modal="true" aria-label="Quem está usando este computador">
    {screen === "hello" && <div className="acx-page"><div className="acx-top"><span/>{live}</div><form className="acx-hello" onSubmit={event => { event.preventDefault(); void attempt(async () => { if (mine.asks) await signIn(); close(); }); }}>
      {who && <Avatar person={who} size={136}/>}<h1>{who ? `Oi, ${firstName(who.name)}` : state.station}</h1><p>{who ? where : "Digite a senha para abrir"}</p>
      {mine.asks && <PasswordField autoFocus required autoComplete="current-password" value={password} disabled={busy} onChange={event => setPassword(event.target.value)}/>}{alert}
      <Main type="submit" busy={busy} autoFocus={!mine.asks}>{who ? `Continuar como ${firstName(who.name)}` : "Entrar"}</Main><Link onClick={() => { setError(""); setPassword(""); setChosen(""); setScreen("switch"); }}>Entrar com outra pessoa</Link></form></div>}
    {screen === "name" && <Page top={live} title="Falta só o seu nome" sub={`Este computador já está ligado à ${state.station}. Nada mudou nos dados.`} foot={<><Link disabled={busy} onClick={() => attempt(async () => { await team!({ op: "person", do: "later" }); close(); })}>Agora não</Link><Main busy={busy} disabled={!person.name.trim()} onClick={() => void save()}>Salvar e abrir</Main></>}><PersonFields value={person} onChange={setPerson}/>{alert}</Page>}
    {screen === "switch" && <Page top={live} title="Quem vai usar agora?" sub="A senha só é pedida na troca de pessoa." foot={<><Link onClick={() => !inside && (who || mine.asks) ? setScreen("hello") : close()}>Voltar</Link><Main busy={busy} disabled={!chosen || !password} onClick={() => attempt(async () => { await signIn(); await team!({ op: "person", do: "use", id: chosen }); await load(); close(); })}>{chosen ? `Entrar como ${firstName(state.people.find(item => item.id === chosen)?.name ?? "")}` : "Escolha quem é"}</Main></>}>
      <div className="acx-people">{state.people.map(item => <button key={item.id} type="button" className="acx-who" aria-pressed={chosen === item.id} onClick={() => setChosen(item.id)}><Avatar person={item} size={84}/>{firstName(item.name)}{item.place && <small>{item.place}</small>}</button>)}
        <button type="button" className="acx-who" onClick={() => { setPerson({ name: "", place: mine.place, color: COLORS[state.people.length % COLORS.length][1], photo: null }); setError(""); setScreen("new"); }}><span className="acx-avatar" style={{ width: 84, height: 84, border: "2px dashed #a9c6ff" }}><UserPlus size={34}/></span>Nova pessoa<small>Nome e avatar</small></button></div>
      <div style={{ maxWidth: 440 }}><PasswordField label={access ? `Senha da ${access}` : "Senha da rádio"} autoComplete="current-password" value={password} disabled={busy} onChange={event => setPassword(event.target.value)}/></div>{alert}</Page>}
    {screen === "new" && <Page top={live} title="Nova pessoa" sub="É assim que a equipe vai ver você." foot={<><Link onClick={() => setScreen("switch")}>Voltar</Link><Main busy={busy} disabled={!person.name.trim() || !password} onClick={() => void save()}>Entrar</Main></>}><PersonFields value={person} onChange={setPerson}/>
      <div style={{ maxWidth: 440 }}><PasswordField label={access ? `Senha da ${access}` : "Senha da rádio"} autoComplete="current-password" value={password} disabled={busy} onChange={event => setPassword(event.target.value)}/></div>{alert}</Page>}
  </div>;
}
