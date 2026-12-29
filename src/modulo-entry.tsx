import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Loader2 } from "lucide-react";
import LocutorAccess, { type AccessProgram } from "@/components/promo/LocutorAccess";
import ModuleUpdate from "@/components/ModuleUpdate";
import type { AccessNews, LocalLocutorRequest, LocalLocutorSession, LocalLocutorStatus } from "@/lib/localLocutor";
import "./styles/fonts.css";
import "./index.css";

type Program = { station: LocalLocutorRequest; onAccess(listen: (news: AccessNews) => void): () => void; onEnded(listen: () => void): () => void };
const program = (window as unknown as { houseMixModule?: Program }).houseMixModule;
const vmix = new URLSearchParams(location.search).get("modulo") === "vmix";
// Two of them, not one with a choice inside: each screen brings its own style.
const Vmix = lazy(() => import("./components/LocalVmixControlWindow")), Player = lazy(() => import("./components/StationPlayerWindow"));
const Screen = vmix ? Vmix : Player;
const about: AccessProgram = { title: vmix ? "House Mix vMix Control" : "House Mix Player", profile: vmix ? "vmix" : "player", stationEmail: true, onNews: listen => program?.onAccess(listen) ?? (() => {}) };
document.title = about.title;
const Waiting = ({ text }: { text: string }) => <div role="status" className="grid min-h-screen place-items-center bg-[#0a0f1e] text-white"><p className="flex items-center gap-3 font-semibold"><Loader2 className="animate-spin" size={20}/>{text}</p></div>;

function Entry() {
  const [status, setStatus] = useState<LocalLocutorStatus | null>(null), [open, setOpen] = useState(false), [searching, setSearching] = useState(false);
  const request = useMemo(() => program?.station, []);
  const read = useCallback(async () => setStatus(await request!("status").catch(() => ({ state: "blocked", canPair: false })) as LocalLocutorStatus), [request]);
  useEffect(() => {
    if (!request) return;
    let live = true, timer: ReturnType<typeof setTimeout> | undefined;
    // Already used here: opens by itself, waiting for the principal when it is still turning on.
    const begin = async () => {
      const value = await request("status").catch(() => ({ state: "blocked", canPair: false })) as LocalLocutorStatus;
      if (!live) return;
      if (value.state !== "paired" || !value.remembered) { setStatus(value); return; }
      try { await request("resume"); if (live) setOpen(true); }
      catch (error) {
        if (!live) return;
        if (/invalid_local_session|invalid_device_credentials|local_station_mismatch/.test(String(error))) { setSearching(false); setStatus({ ...value, remembered: false }); }
        else { setSearching(true); timer = setTimeout(() => void begin(), 4000); }
      }
    };
    void begin();
    const off = program!.onEnded(() => { setOpen(false); void read(); });
    return () => { live = false; clearTimeout(timer); off(); };
  }, [request, read]);
  if (!request) return <Waiting text={`Abra pelo ${about.title}.`}/>;
  if (open) return <Suspense fallback={<Waiting text="Abrindo"/>}><Screen/><ModuleUpdate name={vmix ? "vMix Control" : "Player"}/></Suspense>;
  if (!status) return <Waiting text={searching ? "Procurando o computador principal da rádio" : "Abrindo"}/>;
  return <LocutorAccess request={request} status={status} onStatus={setStatus} onEnter={(_session: LocalLocutorSession) => setOpen(true)} program={about}/>;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><TooltipProvider><MemoryRouter><Entry/><Toaster/><Sonner/></MemoryRouter></TooltipProvider></QueryClientProvider>);
