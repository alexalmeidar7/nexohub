import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { formatTeamKey, isTeamEmail, teamJoinMessage } from "@/lib/teamAccess";
import type { LocalLocutorRequest, LocalLocutorSession, LocalLocutorStatus } from "@/lib/localLocutor";

const loginMessage = (reason: unknown) => {
  const text = String((reason as Error)?.message ?? reason);
  if (text.includes("local_login_locked")) return "Muitas tentativas com a senha errada. Aguarde 5 minutos e tente de novo.";
  if (text.includes("team_other_access")) return "Este computador foi ligado com o acesso de outra função. Entre com o e-mail dela.";
  if (/invalid_credentials|invalid_local_credentials/.test(text)) return "A senha não confere. Use a senha da rádio.";
  if (text.includes("invalid_device_credentials")) return "Este computador foi removido no principal. Use \"Trocar de rádio\" e a chave atual.";
  return "Não encontrei o computador principal. Confira se ele está ligado, com o House Mix aberto e na mesma rede.";
};

/** House Mix Locutor: e-mail, password and, only the first time in this computer, the station's short key. */
export default function LocutorAccess({ request, status, onStatus, onEnter }: { request: LocalLocutorRequest; status: LocalLocutorStatus; onStatus: (value: LocalLocutorStatus) => void; onEnter: (value: LocalLocutorSession) => void }) {
  const first = status.state !== "paired";
  const [email, setEmail] = useState(status.email ?? ""), [password, setPassword] = useState(""), [key, setKey] = useState("");
  const [visible, setVisible] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const enter = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (first && !isTeamEmail(email)) { setError("Use o e-mail de equipe que está no computador principal, em Configurações."); return; }
    setBusy(true); setError("");
    try {
      if (first) {
        // Closing the window here loses nothing: the computer is already linked and only the password is asked next.
        try { if (!await request("join", { email, key })) return; } catch (reason) { setError(teamJoinMessage(reason)); return; }
        onStatus({ state: "paired", canPair: true, email });
      }
      try { onEnter(await request("login", { email, password }) as LocalLocutorSession); } catch (reason) { setError(loginMessage(reason)); }
    } finally { setBusy(false); }
  };
  const field = "h-12 w-full rounded-xl border-[1.5px] border-[#cfd9e8] bg-white px-4 text-[15px] font-semibold text-[#0a2540] outline-none focus:border-[#0055ff] focus:ring-4 focus:ring-[#0055ff]/15 disabled:opacity-60";
  const label = "mb-1.5 mt-3.5 block text-[13px] font-semibold text-[#0a2540]";
  const asTyped = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");
  return <main className="grid min-h-screen place-items-center bg-[#070b16] p-6 text-[#0a2540]" style={{ fontFamily: "Montserrat, sans-serif" }}>
    <form onSubmit={enter} className="w-full max-w-[460px] rounded-3xl bg-white px-8 py-8">
      <h1 className="text-[22px] font-extrabold leading-tight">House Mix Locutor</h1>
      <p className="mb-2 text-sm text-slate-600">{first ? "Primeiro acesso neste computador" : "Entre com o acesso da rádio"}</p>
      {status.state === "blocked" ? <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">O acesso guardado neste computador não pôde ser lido. Reinicie o Locutor. Se continuar, use “Trocar de rádio”.</p> : <>
        <label className={label} htmlFor="loc-email">E-mail</label><input id="loc-email" ref={asTyped} className={field} type="email" autoComplete="username" placeholder="locutor.suaradio@housemix.net" value={email} disabled={busy} onChange={event => setEmail(event.target.value)} required/>
        <label className={label} htmlFor="loc-pass">Senha</label><div className="relative"><input id="loc-pass" ref={asTyped} className={field + " pr-12"} type={visible ? "text" : "password"} autoComplete="current-password" value={password} disabled={busy} onChange={event => setPassword(event.target.value)} required/>
          <button type="button" aria-label={visible ? "Ocultar senha" : "Mostrar senha"} onClick={() => setVisible(value => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600">{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div>
        {first && <><label className={label} htmlFor="loc-key">Chave da rádio</label><input id="loc-key" className={field + " border-[#0055ff] text-[20px] font-extrabold tracking-[3px] !text-[#0055ff]"} autoComplete="off" spellCheck={false} placeholder="K7M4-P2X9" value={key} disabled={busy} onChange={event => setKey(formatTeamKey(event.target.value))} required/>
          <p className="mt-1.5 text-[12.5px] text-slate-600">Está no computador principal, em Configurações, Acesso de equipe.</p></>}
        {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{error}</p>}
        <button disabled={busy} className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#0055ff] text-[15px] font-extrabold text-white hover:bg-[#0049dd] disabled:opacity-60">{busy && <Loader2 size={17} className="animate-spin"/>}{busy ? first ? "Procurando a rádio na rede…" : "Entrando…" : "Entrar"}</button></>}
      {(status.state === "blocked" || !first) && <button type="button" disabled={busy} className="mt-4 w-full text-center text-[13px] font-semibold text-slate-600 underline" onClick={() => void request("forget").then(done => { if (done) { setError(""); setKey(""); onStatus({ state: "unpaired", canPair: true }); } }, () => setError("Não foi possível trocar de rádio agora."))}>Trocar de rádio</button>}
    </form></main>;
}
