import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { LocutorUpdateState } from "./promo/LocutorUpdate";

type Bridge = { update(operation: "status" | "install"): Promise<LocutorUpdateState>; onUpdate(listen: (state: LocutorUpdateState) => void): () => void };
/** The separate programs have their own version: the button only shows when there is a new one. */
export default function ModuleUpdate({ name }: { name: string }) {
  const bridge = (window as unknown as { houseMixModule?: Bridge }).houseMixModule;
  const [state, setState] = useState<LocutorUpdateState | null>(null);
  useEffect(() => { if (!bridge) return; void bridge.update("status").then(setState).catch(() => {}); return bridge.onUpdate(setState); }, [bridge]);
  if (!state || !["available", "downloading", "installing"].includes(state.state)) return null;
  const busy = state.state !== "available";
  return <button type="button" disabled={busy} title={`Versão ${state.next}`} onClick={() => void bridge!.update("install").catch(() => toast.error(`Não foi possível atualizar agora. O ${name} continua funcionando.`))}
    className="fixed bottom-5 right-5 z-[9000] inline-flex h-11 items-center gap-2 rounded-full bg-[#0055ff] px-5 text-sm font-bold text-white hover:bg-[#0049dd] disabled:opacity-80">
    {busy ? <Loader2 size={17} className="animate-spin"/> : <RefreshCw size={17}/>}{state.state === "downloading" ? `Baixando ${Math.round(state.percent ?? 0)}%` : state.state === "installing" ? "Instalando" : `Atualizar o ${name}`}</button>;
}
