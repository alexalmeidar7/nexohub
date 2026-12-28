import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { Loader2, MonitorSmartphone } from "lucide-react";
import logo from "@/assets/house-mix-online.png";
import { AccessError, accessMessage, askEntry, deviceKey, entryState, findRadios, saveAccess, savedAccess, type Radio, type Saved } from "./access";
import { openStation, removed } from "./bridge";

const Workspace = lazy(() => import("@/components/LocalHouseMixWorkspace"));
type Step = { name: "enter" } | { name: "choose"; radios: Radio[] } | { name: "waiting"; radio: Radio } | { name: "opening"; name2: string } | { name: "lost"; access: Saved } | { name: "ready" };
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
let photoWorker: Promise<unknown> | null = null;
/** The photos of the screens come through this helper of the page; without it the page still works. */
const startPhotos = () => photoWorker ??= !navigator.serviceWorker ? Promise.resolve() : Promise.race([wait(6000), (async () => {
  await navigator.serviceWorker.register("/online/sw.js", { scope: "/online/" });
  if (!navigator.serviceWorker.controller) await new Promise<void>(done => navigator.serviceWorker.addEventListener("controllerchange", () => done(), { once: true }));
})()]).catch(() => {});

export default function OnlineApp() {
  const [step, setStep] = useState<Step>(() => { const saved = savedAccess(); return saved ? { name: "opening", name2: saved.name } : { name: "enter" }; });
  const [email, setEmail] = useState(() => savedAccess()?.email ?? localStorage.getItem("housemix-online:email") ?? ""), [password, setPassword] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const turn = useRef(0);

  const open = useCallback(async (access: Saved) => {
    setStep({ name: "opening", name2: access.name });
    try {
      await startPhotos();
      const station = await openStation(access, gone => { saveAccess(null); sessionStorage.setItem("housemix-online:motivo", gone ? "removed" : ""); location.reload(); });
      saveAccess({ ...access, name: station.name });
      setStep({ name: "ready" });
    } catch (problem) {
      const text = String((problem as Error)?.message ?? problem);
      if (removed(problem) || /invalid_local_session/.test(text)) { saveAccess(null); setError(removed(problem) ? accessMessage(new AccessError("removed")) : ""); setStep({ name: "enter" }); return; }
      setStep({ name: "lost", access });
    }
  }, []);
  useEffect(() => {
    const saved = savedAccess(), why = sessionStorage.getItem("housemix-online:motivo"); sessionStorage.removeItem("housemix-online:motivo");
    if (why) setError(accessMessage(new AccessError(why)));
    if (saved) void open(saved);
  }, [open]);
  // The computer of the station may only be restarting: tried again by itself.
  useEffect(() => { if (step.name !== "lost") return; const timer = setTimeout(() => void open(step.access), 15_000); return () => clearTimeout(timer); }, [step, open]);

  async function signIn(radio: Radio, key: string) {
    const response = await fetch((await import("./access")).stationUrl(radio.endereco) + "/v1/operators/login", { method: "POST", signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify({ email: email.trim(), password, remember: true }) }).catch(() => null);
    const value = await response?.json().catch(() => null) as { resume?: string; error?: string } | null;
    if (typeof value?.resume !== "string") throw new AccessError(value?.error === "invalid_credentials" ? "password" : value?.error === "local_login_locked" ? "many" : "offline");
    const access = { host: radio.endereco, name: radio.nome, email: email.trim(), key, resume: value.resume };
    saveAccess(access); setPassword("");
    await open(access);
  }
  async function enter(radio: Radio) {
    const mine = ++turn.current;
    setBusy(true); setError("");
    try {
      let key = deviceKey(radio.endereco, email), entry = await askEntry(radio.endereco, email, password, key);
      // Removed or refused before: it asks again, as a new device.
      if (entry.state === "refused") { key = deviceKey(radio.endereco, email, true); entry = await askEntry(radio.endereco, email, password, key); }
      const here = { ...radio, nome: entry.station || radio.nome };
      let state = entry.state;
      if (state === "waiting") setStep({ name: "waiting", radio: here });
      while (state === "waiting") {
        await wait(4000);
        if (turn.current !== mine) return;
        state = await entryState(radio.endereco, key).catch(() => "waiting" as const);
      }
      if (turn.current !== mine) return;
      if (state === "refused") throw new AccessError("refused");
      await signIn(here, key);
    } catch (problem) { if (turn.current === mine) { setStep({ name: "enter" }); setError(accessMessage(problem)); } }
    finally { if (turn.current === mine) setBusy(false); }
  }
  async function submit() {
    if (busy) return;
    if (!email.includes("@") || !password) { setError("Preencha o e-mail e a senha da rádio."); return; }
    setBusy(true); setError("");
    try {
      localStorage.setItem("housemix-online:email", email.trim());
      const radios = await findRadios(email);
      if (!radios.length) throw new AccessError("unknown");
      if (radios.length > 1) { setStep({ name: "choose", radios }); setBusy(false); return; }
      await enter(radios[0]);
    } catch (problem) { setError(accessMessage(problem)); setBusy(false); }
  }
  const back = () => { turn.current++; setBusy(false); setStep({ name: "enter" }); };

  if (step.name === "ready") return <Suspense fallback={<Shell><Opening name=""/></Shell>}><MemoryRouter><Workspace/></MemoryRouter></Suspense>;
  return <Shell>
    {step.name === "enter" && <form className="w-full max-w-[400px] rounded-2xl bg-[#0a1428] p-6" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label className="mb-1.5 block text-sm font-bold text-[#b9c7dd]" htmlFor="hmo-email">E-mail</label>
      <input id="hmo-email" className="hmo-field mb-4" type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} disabled={busy} onChange={event => setEmail(event.target.value)}/>
      <label className="mb-1.5 block text-sm font-bold text-[#b9c7dd]" htmlFor="hmo-password">Senha</label>
      <input id="hmo-password" className="hmo-field mb-5" type="password" name="password" autoComplete="current-password" value={password} disabled={busy} onChange={event => setPassword(event.target.value)}/>
      {error && <p role="alert" className="mb-4 rounded-xl bg-[#3a1220] px-4 py-3 text-sm font-semibold text-[#ffc9d3]">{error}</p>}
      <button type="submit" className="hmo-button" disabled={busy}>{busy && <Loader2 size={18} className="animate-spin"/>}{busy ? "Entrando" : "Entrar"}</button>
      <p className="mt-4 text-center text-sm text-[#b9c7dd]">É o mesmo e-mail e senha da rádio.</p>
    </form>}
    {step.name === "choose" && <div className="w-full max-w-[400px] rounded-2xl bg-[#0a1428] p-6">
      <h1 className="mb-4 text-xl font-extrabold">Qual rádio você quer abrir?</h1>
      <div className="space-y-2.5">{step.radios.map(radio => <button key={radio.endereco} type="button" disabled={busy} className="hmo-tile block w-full" onClick={() => void enter(radio)}>{radio.nome}</button>)}</div>
      <button type="button" className="mt-5 w-full text-sm font-bold text-[#9dbdff]" onClick={back}>Voltar</button>
    </div>}
    {step.name === "waiting" && <div role="status" className="max-w-[360px] text-center">
      <MonitorSmartphone size={72} strokeWidth={1.4} className="mx-auto mb-6 text-[#5b93ff]"/>
      <h1 className="mb-3 text-[22px] font-extrabold leading-tight">Aguardando a rádio autorizar</h1>
      <p className="text-[15px] leading-relaxed text-[#b9c7dd]">Peça para liberarem este aparelho no House Mix da {step.radio.nome}, no computador principal.</p>
      <p className="mt-6 text-[15px] text-[#b9c7dd]">Abre sozinho quando for liberado. Deixe esta página aberta.</p>
      <button type="button" className="mt-7 text-sm font-bold text-[#9dbdff]" onClick={back}>Cancelar</button>
    </div>}
    {step.name === "opening" && <Opening name={step.name2}/>}
    {step.name === "lost" && <div role="alert" className="max-w-[380px] text-center">
      <h1 className="mb-3 text-[22px] font-extrabold leading-tight">Sem contato com a {step.access.name || "rádio"}</h1>
      <p className="mb-6 text-[15px] leading-relaxed text-[#b9c7dd]">{accessMessage(null)} Tento de novo sozinho a cada 15 segundos.</p>
      <button type="button" className="hmo-button" onClick={() => void open(step.access)}>Tentar agora</button>
      <button type="button" className="mt-5 text-sm font-bold text-[#9dbdff]" onClick={() => { saveAccess(null); setStep({ name: "enter" }); }}>Entrar com outro acesso</button>
    </div>}
  </Shell>;
}
function Shell({ children }: { children: React.ReactNode }) {
  return <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#050914] px-5 py-8 text-white" style={{ fontFamily: "'Montserrat', sans-serif" }}>
    <img src={logo} alt="Nexo House Mix Online" className="mb-8 w-[230px]"/>{children}</main>;
}
const Opening = ({ name }: { name: string }) => <p role="status" className="flex items-center gap-3 text-base font-semibold text-[#d8e2f4]"><Loader2 size={20} className="animate-spin"/>{name ? `Abrindo a ${name}` : "Abrindo o House Mix"}</p>;
