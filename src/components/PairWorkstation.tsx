import { useEffect, useState } from "react";

const messages: [string, string][] = [
  ["invalid_station_link", "Este código não está completo. Copie de novo no computador principal."],
  ["station_link_refused", "O código venceu ou já foi usado. Gere outro no computador principal."],
  ["station_link_unreachable", "Não encontrei o computador principal. Confira se ele está ligado, com o House Mix aberto e na mesma rede."],
];

/** Secondary computer (S1, S2…): one code, made on the principal, links this House Mix to its database. */
export default function PairWorkstation({ desktop }: { desktop: NonNullable<Window["houseMixDesktop"]> }) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  useEffect(() => {
    let active = true;
    void desktop.canPairWorkstation?.().then(value => { if (active) setAvailable(value); }).catch(() => {});
    return () => { active = false; };
  }, [desktop]);
  if (!available) return null;
  async function connect() {
    setBusy(true);
    setError("");
    try { await desktop.pairWorkstation?.(code); }
    catch (reason) {
      const text = String((reason as Error)?.message ?? reason);
      setError(messages.find(([key]) => text.includes(key))?.[1] ?? "Não foi possível ligar este computador. Tente de novo.");
    }
    finally { setBusy(false); }
  }
  return <div className="mt-3 space-y-2">
    <label className="block text-xs font-semibold text-[#A9B9D2]">Código do computador principal
      <textarea className="mt-1 block h-20 w-full resize-none break-all rounded-lg border border-[#172B4B] bg-[#0B1730] px-3 py-2 text-xs text-white outline-none focus:border-[#2F6BFF]"
        autoComplete="off" spellCheck={false} value={code} disabled={busy} onChange={event => { setCode(event.target.value); setError(""); }} />
    </label>
    <button type="button" className="w-full rounded-lg bg-[#0065F9] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
      disabled={busy || !code.trim()} onClick={() => void connect()}>
      {busy ? "Ligando…" : "Ligar ao computador principal"}
    </button>
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
  </div>;
}
