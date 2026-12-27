import { useEffect, useState } from "react";
import { AlertTriangle, LayoutDashboard, Settings2 } from "lucide-react";
import DesktopLanRoleSection from "../DesktopLanRoleSection";
import SyncDashboard from "./SyncDashboard";
import SyncErrors from "./SyncErrors";
import LocalStationComputers from "../LocalStationComputers";

type Tab = "painel" | "modo-local" | "erros";
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "painel", label: "Painel", icon: <LayoutDashboard size={14}/> },
  { id: "modo-local", label: "Configurar modo local", icon: <Settings2 size={14}/> },
  { id: "erros", label: "Erros", icon: <AlertTriangle size={14}/> },
];

export default function SyncSettings({ stationId }: { stationId: string }) {
  const [tab, setTab] = useState<Tab>("painel");
  // Offline, the list of computers comes from the station's own database.
  const [local, setLocal] = useState(false);
  useEffect(() => {
    let active = true;
    void window.houseMixDesktop?.localAccount?.("status").then(info => { if (active) setLocal(info?.local === true && info.signedIn === true); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return <div className="space-y-5">
    <div role="tablist" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
      {TABS.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}
        className={"inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold " +
          (tab === item.id ? "bg-[#0055ff] text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>{item.icon}{item.label}</button>)}
    </div>
    {tab === "painel" && <SyncDashboard onConfigure={() => setTab("modo-local")}/>}
    {tab === "modo-local" && (local && window.houseMixDesktop?.stationLink
      ? <LocalStationComputers link={window.houseMixDesktop.stationLink}/> : <DesktopLanRoleSection stationId={stationId}/>)}
    {tab === "erros" && <SyncErrors/>}
  </div>;
}
