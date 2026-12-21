import { useEffect, useState } from "react";

export default function PairWorkstation({ desktop, recovery = false, title, defaultOpen = false }: {
  desktop: NonNullable<Window["houseMixDesktop"]>;
  recovery?: boolean;
  title?: string;
  defaultOpen?: boolean;
}) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [invite, setInvite] = useState("");
  const [label, setLabel] = useState("");
  useEffect(() => {
    let active = true;
    void desktop.canPairWorkstation?.(recovery).then(value => {
      if (active) setAvailable(value);
    }).catch(() => {});
    return () => { active = false; };
  }, [desktop, recovery]);
  if (!available) return null;
  async function connect() {
    setBusy(true);
    setError(false);
    try { await desktop.pairWorkstation?.(invite.trim(), label.trim()); }
    catch { setError(true); }
    finally { setBusy(false); }
  }
  return <details open={defaultOpen || undefined} className="mt-3 rounded-xl bg-white p-3 text-sm text-slate-800">
    <summary className="cursor-pointer font-semibold">{title ?? (recovery ? "Recuperar pareamento" : "Parear computador secundário")}</summary>
    {recovery && <p className="mt-2">Use um novo convite do administrador da mesma emissora.</p>}
    <label className="mt-2 block">Nome deste computador
      <input className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" maxLength={120}
        value={label} disabled={busy} onChange={event => setLabel(event.target.value)} />
    </label>
    <label className="mt-2 block">Código de uso único
      <input className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" type="password" maxLength={43}
        autoComplete="off" value={invite} disabled={busy} onChange={event => setInvite(event.target.value)} />
    </label>
    <button type="button" className="mt-2 rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-50"
      disabled={busy || !label.trim() || !/^[A-Za-z0-9_-]{43}$/.test(invite.trim())} onClick={() => void connect()}>
      {busy ? "Pareando…" : "Verificar certificado e parear"}
    </button>
    {error && <p role="alert" className="mt-2">O pareamento não foi confirmado. Confira o convite e o acesso ao servidor principal.</p>}
  </details>;
}
