import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, MonitorSmartphone } from "lucide-react";
import { toast } from "sonner";
import { TEAM_NAMES, teamOf, type TeamList } from "@/lib/teamAccess";

/** In the principal: someone outside the station asked to use the House Mix. Nobody enters before this answer. */
export default function OnlineApproval({ team, every = 10_000 }: { team: NonNullable<NonNullable<Window["houseMixDesktop"]>["teamAccess"]>; every?: number }) {
  const [waiting, setWaiting] = useState<TeamList["devices"]>([]), [later, setLater] = useState<string[]>([]), [busy, setBusy] = useState("");
  const read = useCallback(() => team({ op: "list" }).then(value => { const list = value as TeamList; setWaiting(list.online?.enabled ? list.devices.filter(item => item.waiting) : []); }, () => {}), [team]);
  useEffect(() => { void read(); const timer = window.setInterval(() => void read(), every); return () => window.clearInterval(timer); }, [read, every]);
  const item = waiting.find(device => !later.includes(device.id));
  if (!item) return null;
  const profile = teamOf(item.email);
  const answer = async (op: "approve" | "refuse") => {
    setBusy(op);
    try { await team({ op, id: item.id }); toast.success(op === "approve" ? "Aparelho autorizado." : "Aparelho recusado."); await read(); }
    catch { toast.error("Não foi possível concluir. Tente de novo."); }
    finally { setBusy(""); }
  };
  return createPortal(<div role="dialog" aria-modal="false" aria-labelledby="hmo-pedido" className="fixed bottom-6 right-6 z-[10000] w-[min(520px,calc(100vw-32px))] rounded-[20px] bg-white p-7 text-[#0a2540]" style={{ boxShadow: "0 22px 60px rgba(5,9,20,.45)", fontFamily: "'Montserrat', sans-serif" }}>
    <div className="flex items-center gap-4"><MonitorSmartphone size={42} strokeWidth={1.7} className="shrink-0 text-[#05f]"/>
      <div className="min-w-0"><h2 id="hmo-pedido" ref={node => node?.style.setProperty("text-transform", "none", "important")} className="text-xl font-extrabold leading-tight">Liberar este aparelho?</h2><p className="mt-0.5 text-[15px] text-slate-600">{item.label}, {profile ? `acesso ${TEAM_NAMES[profile].name}` : "login da rádio"}</p></div></div>
    <p className="my-5 text-[15px] leading-relaxed">Ele vai entrar no House Mix de fora da rádio com <b className="break-all" style={{ textTransform: "none" }}>{item.email}</b>. Libere só se você conhece quem pediu.</p>
    <div className="flex flex-wrap gap-3">
      <button type="button" disabled={Boolean(busy)} onClick={() => void answer("approve")} className="inline-flex h-12 items-center gap-2 rounded-full bg-[#05f] px-6 text-[15px] font-bold text-white hover:bg-[#0047d4] disabled:opacity-60">{busy === "approve" && <Loader2 size={16} className="animate-spin"/>}Autorizar</button>
      <button type="button" disabled={Boolean(busy)} onClick={() => void answer("refuse")} className="h-12 rounded-full bg-[#eaf0fa] px-6 text-[15px] font-bold text-[#0a2540] hover:bg-[#dbe6f7] disabled:opacity-60">Recusar</button>
      <button type="button" disabled={Boolean(busy)} onClick={() => setLater(list => [...list, item.id])} className="h-12 px-3 text-[15px] font-bold text-[#05f]">Ver depois</button>
    </div>
  </div>, document.body);
}
