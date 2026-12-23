import { useEffect, useRef, useState } from "react";
import { activationReasons } from "./StationActivation";

// "Entrar sem internet": the station's emergency package (made from a backup on the operator's computer)
// is loaded into this computer's local database and the House Mix opens in local mode. No cloud login,
// no request to the cloud. Every step is confirmed in a native dialog by the desktop.
type Desktop = NonNullable<Window["houseMixDesktop"]>;
type Unlocked = { owner: string; name: string; backupAt: string; counts?: Record<string, number> };
type Progress = { phase?: string; reason?: string; done?: number; total?: number; table?: string; deferredMedia?: number };
type Status = { password?: boolean | null; state?: string; busy?: boolean; progress?: Progress; active?: boolean };

const phaseText: Record<string, string> = {
  source: "Lendo o pacote…", prepare: "Preparando o banco deste computador…", "start-runtime": "Ligando o banco deste computador…",
  media: "Copiando imagens…", programs: "Gravando programas, roteiros e agenda…", music: "Gravando a música no ar…", verify: "Conferindo a cópia…",
};
const fieldClass = "w-full rounded-lg border border-[#172B4B] bg-[#0B1730] px-3 py-2 text-sm text-white outline-none focus:border-[#2F6BFF]";
const buttonClass = "w-full rounded-lg bg-[#0065F9] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";

export default function OfflineEntry({ desktop }: { desktop: Desktop }) {
  const call = desktop.stationActivation!;
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState("");
  const [key, setKey] = useState("");
  const [pkg, setPkg] = useState<Unlocked | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const poll = useRef<number>();

  const refresh = async (owner: string) => {
    try { setStatus(await call("status", { owner }) as Status); } catch { /* the next poll tries again */ }
  };
  useEffect(() => {
    if (!pkg) return;
    void refresh(pkg.owner);
    poll.current = window.setInterval(() => void refresh(pkg.owner), 1500);
    return () => window.clearInterval(poll.current);
  }, [pkg]); // eslint-disable-line react-hooks/exhaustive-deps

  const reason = (e: unknown) => {
    const code = String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
    return activationReasons[code] ?? "Não foi possível continuar. Nada foi apagado.";
  };
  const choose = async () => {
    setError("");
    try {
      const r = await call("package-choose", {}) as { file: string } | null;
      if (r) { setFile(r.file); setPkg(null); setKey(""); }
    } catch (e) { setError(reason(e)); }
  };
  const unlock = async () => {
    setError("");
    try { setPkg(await call("package-unlock", { key }) as Unlocked); } catch (e) { setError(reason(e)); }
  };
  const p = status?.progress;
  const hasPassword = status?.password === true;
  const passwordOk = password.length >= 10 && password.length <= 128 && (hasPassword || password === confirm);
  const load = async () => {
    if (!pkg || !passwordOk) return;
    setError(""); setRunning(true);
    try { await call("start", { owner: pkg.owner, package: true, password }); } catch (e) { setError(reason(e)); }
    finally { setRunning(false); void refresh(pkg.owner); }
  };
  const openLocal = async () => {
    if (!pkg) return;
    setError(""); setRunning(true);
    try { await call("activate", { owner: pkg.owner, package: true, password }); } catch (e) { setError(reason(e)); }
    finally { setRunning(false); void refresh(pkg.owner); }
  };

  if (!open) return (
    <button type="button" className={buttonClass + " mt-2"} onClick={() => setOpen(true)}>Entrar sem internet</button>
  );
  const verified = p?.phase === "verified";
  const failed = p?.phase === "failed" || p?.phase === "cancelled";
  return (
    <div className="mt-2 space-y-3 text-left text-sm text-[#D8E2F4]" aria-live="polite">
      <p className="font-semibold text-white">Entrar sem internet</p>
      <p className="text-xs text-[#9AAAC4]">Use o pacote da sua rádio e a chave que veio com ele. Nada é enviado à internet.</p>
      <button type="button" className={buttonClass} disabled={running} onClick={choose}>{file ? "Trocar o pacote" : "Escolher o pacote"}</button>
      {file && <p className="truncate text-xs">Pacote: {file}</p>}
      {file && !pkg && <>
        <input className={fieldClass} placeholder="Chave do pacote (XXXXX-XXXXX-…)" value={key} onChange={e => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
        <button type="button" className={buttonClass} disabled={key.replace(/[^A-Za-z0-9]/g, "").length !== 25} onClick={unlock}>Abrir o pacote</button>
      </>}
      {pkg && <p className="rounded-lg bg-[#0B1730] p-2 text-xs"><b className="text-white">{pkg.name}</b><br />Backup de {new Date(pkg.backupAt).toLocaleString("pt-BR")}
        {pkg.counts && <> • {pkg.counts.programs} programas • {pkg.counts.scripts} roteiros</>}</p>}
      {pkg && !verified && !running && status && status.password !== null && <>
        <input className={fieldClass} type="password" placeholder={hasPassword ? "Senha local deste computador" : "Crie a senha local (mínimo 10 caracteres)"} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" />
        {!hasPassword && <input className={fieldClass} type="password" placeholder="Repita a senha local" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" />}
        <button type="button" className={buttonClass} disabled={!passwordOk} onClick={load}>Carregar e conferir</button>
      </>}
      {pkg && status?.password === null && !running && <p className="text-xs">Preparando… aguarde.</p>}
      {running && !verified && <p role="status">{phaseText[p?.phase ?? ""] ?? "Trabalhando…"}{p?.total ? ` ${p.done ?? 0} de ${p.total}` : ""}</p>}
      {failed && !running && <p role="alert" className="text-[#FFB4B4]">{activationReasons[p?.reason ?? ""] ?? "Algo interrompeu a carga. Nada foi apagado."}</p>}
      {verified && <>
        <p role="status" className="text-[#9FE6B8]">Dados carregados e conferidos neste computador.{p?.deferredMedia ? ` ${p.deferredMedia} imagens ou vídeos não vieram no pacote; os links foram mantidos.` : ""}</p>
        <button type="button" className={buttonClass} disabled={running || password.length < 10} onClick={openLocal}>Abrir o House Mix no modo local</button>
        {password.length < 10 && <input className={fieldClass} type="password" placeholder="Senha local deste computador" value={password} onChange={e => setPassword(e.target.value)} />}
      </>}
      {error && <p role="alert" className="text-[#FFB4B4]">{error}</p>}
    </div>
  );
}
