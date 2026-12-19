import {cleanTpText,type TpLocal} from "./tp-local";
import { useState, useEffect, useRef } from "react";
import { Settings, Minus, Plus, Play, Pause, RotateCcw, Type, FileText, FlipHorizontal2, FlipVertical2, SlidersHorizontal, LogOut, MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { User } from "@supabase/supabase-js";
import { Roteiro, extractRoteiroHtml, tpControlBtnClasses, tpControlBtnActiveClasses } from "./tp-utils";
import { ensureActiveTeleprompter } from "./tp-db";
import TpMessage from "./TpMessage";

interface TpControllerProps {
  user: User | null;
  local?:TpLocal;
  onBack: () => void;
}

export default function TpController({ user, onBack, local }: TpControllerProps) {
  const [showMessagePopup, setShowMessagePopup] = useState(false);
  const [tpState, setTpState] = useState<any>(null);
  const [connected, setConnected] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [roteiros, setRoteiros] = useState<Roteiro[]>([]);
  const [selectedRoteiroId, setSelectedRoteiroId] = useState("");
  const [tab, setTab] = useState<"roteiros" | "manual">("roteiros");
  const [inputText, setInputText] = useState("");

  useEffect(() => {
    if (!user) return;
    supabase
      .from("roteiros")
      .select("id, programa_nome, titulo, data_programa, horario, conteudo_html, numero_roteiro")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30)
      .then(({ data }) => { if (data) setRoteiros(data); });
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void ensureActiveTeleprompter(user.id).catch((error) => {
      console.error("Erro ao garantir TP ativo no controle:", error);
    });
  }, [user]);

  const lastStateAtRef = useRef(0);
  const controllerPresenceKeyRef = useRef(`tp-controller-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`);
  const [tpPresenceOnline, setTpPresenceOnline] = useState(false);

  useEffect(() => {
    if (!user) return;

    const ch = supabase
      .channel(`tp-state-${user.id}`, {
        config: {
          broadcast: { self: true },
          presence: { key: controllerPresenceKeyRef.current },
        },
      })
      .on("broadcast", { event: "tp-state" }, (payload: any) => {
        setTpState(payload.payload);
        lastStateAtRef.current = Date.now();
      })
      .on("presence", { event: "sync" }, () => {
        const peers = Object.values(ch.presenceState()).flat() as any[];
        const hasScreen = peers.some((peer) => peer?.role === "screen");
        setTpPresenceOnline(hasScreen);
      });

    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void ch.track({ role: "controller", at: new Date().toISOString() });
      }
      if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setTpPresenceOnline(false);
      }
    });

    return () => {
      setTpPresenceOnline(false);
      void ch.untrack();
      supabase.removeChannel(ch);
    };
  }, [user]);

  const cmdChannelRef = useRef<any>(null);
  const cmdReadyRef = useRef(false);
  const [cmdReady, setCmdReady] = useState(false);
  const cmdReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cmdConnectPromiseRef = useRef<Promise<boolean> | null>(null);

  function scheduleCmdReconnect(delay = 1200) {
    if (cmdReconnectTimerRef.current) return;
    cmdReconnectTimerRef.current = setTimeout(() => {
      cmdReconnectTimerRef.current = null;
      void connectCmdChannel(true);
    }, delay);
  }

  function connectCmdChannel(force = false): Promise<boolean> {
    if (!user) return Promise.resolve(false);

    if (!force && cmdChannelRef.current && cmdReadyRef.current) {
      return Promise.resolve(true);
    }

    // If forcing, clear any pending promise so we actually reconnect
    if (force) {
      cmdConnectPromiseRef.current = null;
    }

    if (cmdConnectPromiseRef.current) return cmdConnectPromiseRef.current;

    cmdConnectPromiseRef.current = new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cmdConnectPromiseRef.current = null;
        resolve(ok);
      };

      if (cmdChannelRef.current) {
        try {
          supabase.removeChannel(cmdChannelRef.current);
        } catch (_) {}
        cmdChannelRef.current = null;
      }

      cmdReadyRef.current = false;
      setCmdReady(false);

      const ch = supabase.channel(`tp-control-${user.id}`, { config: { broadcast: { self: true } } });
      cmdChannelRef.current = ch;

      ch.subscribe((status) => {
        console.log("[TP Controller] cmd channel status:", status);
        const ready = status === "SUBSCRIBED";
        cmdReadyRef.current = ready;
        setCmdReady(ready);

        if (ready) {
          finish(true);
          return;
        }

        if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          finish(false);
          scheduleCmdReconnect();
        }
      });

      setTimeout(() => finish(cmdReadyRef.current), 3000);
    });

    return cmdConnectPromiseRef.current;
  }

  useEffect(() => {
    if (!user) return;

    void connectCmdChannel(true);

    const watchdog = setInterval(() => {
      if (!cmdReadyRef.current) {
        void connectCmdChannel(true);
      }
    }, 5000);

    return () => {
      clearInterval(watchdog);
      if (cmdReconnectTimerRef.current) {
        clearTimeout(cmdReconnectTimerRef.current);
        cmdReconnectTimerRef.current = null;
      }
      cmdConnectPromiseRef.current = null;
      cmdReadyRef.current = false;
      setCmdReady(false);
      if (cmdChannelRef.current) {
        try {
          supabase.removeChannel(cmdChannelRef.current);
        } catch (_) {}
        cmdChannelRef.current = null;
      }
    };
  }, [user]);

  useEffect(()=>{
    if(!local)return;
    let live=true;
    void local.scripts().then(rows=>{if(live)setRoteiros(rows);}).catch(console.error);
    const off=local.subscribe(({event,payload})=>{
      if(event!=="tp-state")return;
      const html=payload.isHtmlContent===true;
      setTpState({...payload,displayText:cleanTpText(String(payload.displayText??""),html)});
      lastStateAtRef.current=Date.now();
      setTpPresenceOnline(true);
      setCmdReady(true);
    });
    const timer=setInterval(()=>setTpPresenceOnline(Date.now()-lastStateAtRef.current<8000),1000);
    return ()=>{live=false;off();clearInterval(timer);};
  },[local]);

  async function sendCommand(action: string, value?: any) {
    if(local){
      try{await local.send({event:"tp-command",payload:{action,value}});setCmdReady(true);}
      catch(error){setCmdReady(false);console.error(error);}
      return;
    }
    const message = {
      type: "broadcast" as const,
      event: "tp-command" as const,
      payload: { action, value },
    };

    // Try to send via broadcast channel (best effort, non-blocking)
    if (cmdChannelRef.current && cmdReadyRef.current) {
      try {
        const sendStatus = await cmdChannelRef.current.send(message);
        if (sendStatus !== "ok") {
          cmdReadyRef.current = false;
          setCmdReady(false);
          scheduleCmdReconnect(0);
        }
        return;
      } catch (err) {
        cmdReadyRef.current = false;
        setCmdReady(false);
        scheduleCmdReconnect(0);
      }
    }

    // Fallback: reconnect in background for next command
    void connectCmdChannel(true);
  }


  // Poll DB for cross-network TP status (fallback)
  const [dbTpOnline, setDbTpOnline] = useState(false);
  useEffect(() => {
    if (!user) return;
    let active = true;
    async function checkDb() {
      const { data } = await (supabase as any)
        .from("teleprompters")
        .select("last_seen")
        .eq("user_id", user!.id)
        .eq("ativo", true)
        .order("last_seen", { ascending: false, nullsFirst: false })
        .limit(1);
      if (!active) return;
      if (data && data.length > 0 && data[0].last_seen) {
        setDbTpOnline(Date.now() - new Date(data[0].last_seen).getTime() < 15000);
      } else {
        setDbTpOnline(false);
      }
    }
    checkDb();
    const interval = setInterval(checkDb, 5000);
    return () => { active = false; clearInterval(interval); };
  }, [user]);

  useEffect(() => {
    const id = setInterval(() => {
      setConnected(tpPresenceOnline || dbTpOnline);
    }, 1000);
    return () => clearInterval(id);
  }, [tpPresenceOnline, dbTpOnline]);

  // Fallback: if state got stale, request a fresh snapshot from TP screen
  useEffect(() => {
    if (!user || !(tpPresenceOnline || dbTpOnline)) return;
    const id = setInterval(() => {
      const stale = !lastStateAtRef.current || Date.now() - lastStateAtRef.current > 5000;
      if (stale) {
        void sendCommand("requestState");
      }
    }, 1500);
    return () => clearInterval(id);
  }, [user, tpPresenceOnline, dbTpOnline]);

  // Fallback: load saved text from DB when no realtime state received
  useEffect(() => {
    if (!user || tpState) return;
    const timer = setTimeout(async () => {
      if (tpState) return; // got state in the meantime
      const { data } = await (supabase as any)
        .from("teleprompters")
        .select("texto_atual, is_html")
        .eq("user_id", user.id)
        .eq("ativo", true)
        .limit(1);
      if (data && data.length > 0 && data[0].texto_atual) {
        setTpState((prev: any) => prev || {
          scrolling: false,
          speed: 2,
          fontSize: 60,
          flipH: false,
          flipV: false,
          displayText: data[0].texto_atual,
          isHtmlContent: data[0].is_html || false,
          timerSeconds: 0,
          scrollPos: 50,
        });
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [user, tpState]);

  const scrolling = tpState?.scrolling ?? false;
  const speed = tpState?.speed ?? 2;
  const fontSize = tpState?.fontSize ?? 60;
  const flipH = tpState?.flipH ?? false;
  const flipV = tpState?.flipV ?? false;
  const displayText = tpState?.displayText ?? "";
  const isHtmlContent = tpState?.isHtmlContent ?? false;
  const timerSeconds = tpState?.timerSeconds ?? 0;
  const serverScrollPos = tpState?.scrollPos ?? 50;

  const localScrollRef = useRef(50);
  const previewTextRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    localScrollRef.current = serverScrollPos;
    if (previewTextRef.current) previewTextRef.current.style.top = `${serverScrollPos}%`;
  }, [serverScrollPos]);

  useEffect(() => {
    if (!scrolling) return;
    let animId: number;
    const animate = () => {
      localScrollRef.current -= speed * 0.1;
      if (previewTextRef.current) previewTextRef.current.style.top = `${localScrollRef.current}%`;
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animId);
  }, [scrolling, speed]);

  const timerDisplay = (() => {
    const m = Math.floor(timerSeconds / 60).toString().padStart(2, "0");
    const s = (timerSeconds % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  })();

  const [clock, setClock] = useState("00:00");
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock(now.getHours().toString().padStart(2, "0") + ":" + now.getMinutes().toString().padStart(2, "0"));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (showSetup) { setShowSetup(false); return; }
        onBack();
        return;
      }
      if (showSetup) return;
      if (e.code === "Space") { e.preventDefault(); sendCommand("toggle"); }
      if (e.code === "NumpadAdd" || (e.key === "+" && e.location === 3)) { e.preventDefault(); sendCommand("speed", Math.min(10, speed + 1)); }
      if (e.code === "NumpadSubtract" || (e.key === "-" && e.location === 3)) { e.preventDefault(); sendCommand("speed", Math.max(0, speed - 1)); }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [showSetup, speed, onBack]);

  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (showSetup) return;
      e.preventDefault();
      sendCommand("scrollStep", e.deltaY > 0 ? -60 : 60);
    };
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [showSetup]);

  async function loadTextIntoTp(text: string, html: boolean) {
    const normalized = text.trim();
    if(!normalized)return;
    if(local){
      try{await local.save(normalized,html);await sendCommand("loadTextFromDb");setShowSetup(false);setInputText("");}
      catch(error){console.error(error);}
      return;
    }
    if(!user)return;

    let activeTpId: string | null = null;
    try {
      const tp = await ensureActiveTeleprompter(user.id);
      activeTpId = tp.id;
    } catch (error) {
      console.error("Erro ao preparar TP para carregar texto:", error);
    }

    setShowSetup(false);
    setInputText("");
    setTpState((prev: any) => ({
      ...(prev || {}),
      displayText: normalized,
      isHtmlContent: html,
      scrolling: false,
      timerSeconds: 0,
      scrollPos: 50,
    }));

    const updateQuery = (supabase as any)
      .from("teleprompters")
      .update({ texto_atual: normalized, is_html: html });

    const { error } = activeTpId
      ? await updateQuery.eq("id", activeTpId).eq("user_id", user.id)
      : await updateQuery.eq("user_id", user.id).eq("ativo", true);

    if (error) {
      await sendCommand("loadText", { text: normalized, html });
      return;
    }

    await sendCommand("loadTextFromDb");
  }

  function handleLoadRoteiro() {
    if(local&&selectedRoteiroId){void local.script(selectedRoteiroId).then(text=>loadTextIntoTp(text,false)).catch(console.error);return;}
    const r = roteiros.find((x) => x.id === selectedRoteiroId);
    if (r) {
      const parsed = extractRoteiroHtml(r.conteudo_html);
      void loadTextIntoTp(parsed || "Roteiro sem conteúdo.", true);
    }
  }

  function handleLoadManual() {
    if (inputText.trim()) {
      void loadTextIntoTp(inputText, false);
    }
  }

  const isReconnecting = !cmdReady && (tpPresenceOnline || dbTpOnline);

  const statusLabel = isReconnecting
    ? "Reconectando..."
    : !(tpPresenceOnline || dbTpOnline)
      ? "Aguardando TP..."
      : !tpState
        ? "Sincronizando ambiente..."
        : "TP Conectado";

  const statusDotClass = isReconnecting
    ? "bg-yellow-500 shadow-[0_0_8px_rgba(234,179,8,0.5)] animate-pulse"
    : connected
      ? "bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]"
      : "bg-destructive shadow-[0_0_8px_rgba(239,68,68,0.5)]";

  return (
    <div className="h-screen flex flex-col items-center justify-center bg-tp font-sans p-5">
      {/* Reconnecting banner */}
      {isReconnecting && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-yellow-500/90 text-black text-xs font-bold text-center py-1.5 animate-pulse">
          ⚡ Reconectando com o Teleprompter...
        </div>
      )}

      {/* Header */}
      <div className="tp-ctrl-header flex items-center gap-3 mb-4 flex-wrap justify-center">
        <SlidersHorizontal size={20} className="text-tp-accent" />
        <span className="text-tp-foreground text-base font-bold">Controle Remoto do TP</span>
        <div className={`w-2.5 h-2.5 rounded-full ml-2 ${statusDotClass}`} />
        <span className={`text-[11px] ${isReconnecting ? "text-yellow-400 font-semibold" : "text-tp-muted"}`}>
          {statusLabel}
        </span>
      </div>

      {/* TP Preview Mirror */}
      <div className="tp-ctrl-preview relative bg-tp-display rounded-xl overflow-hidden border border-tp-border shadow-[0_16px_48px_hsl(var(--tp-shadow))]" style={{ width: "min(900px, 90vw)", height: "min(500px, 55vh)" }}>
        <div className="absolute top-0 left-0 right-0 h-1/4 bg-gradient-to-b from-tp-display via-tp-display/85 to-transparent pointer-events-none z-[8]" />
        <div className="absolute bottom-0 left-0 right-0 h-[15%] bg-gradient-to-t from-tp-display to-transparent pointer-events-none z-[8]" />
        <div className="absolute left-0 top-1/2 -translate-y-1/2 z-10">
          <div className="w-0 h-0 border-t-[12px] border-t-transparent border-b-[12px] border-b-transparent border-l-[20px] border-l-tp-accent drop-shadow-[0_0_6px_hsl(var(--tp-accent)/0.5)]" />
        </div>
        <div className="absolute left-6 right-6 top-1/2 h-px bg-tp-accent/30 z-[6]" />

        <div ref={previewTextRef} className="absolute text-tp-foreground font-normal" style={{
          width: "75%", fontSize: `${Math.max(14, fontSize * 0.3)}px`, lineHeight: 1.5,
          textAlign: "center", whiteSpace: "pre-wrap",
          top: `${serverScrollPos}%`, left: "12.5%",
          textShadow: "0 1px 8px rgba(0,0,0,0.5)",
          transform: `${flipH ? "scaleX(-1)" : ""} ${flipV ? "scaleY(-1)" : ""}`.trim() || "none",
        }}>
          {isHtmlContent ? <span dangerouslySetInnerHTML={{ __html: displayText }} /> : displayText}
        </div>

        <div className="absolute top-3 right-4 z-20 flex items-center gap-3">
          <span className="text-tp-muted text-[10px] font-semibold">{clock}</span>
          <span className={`text-[10px] font-bold transition-colors ${scrolling ? "text-tp-accent" : "text-tp-muted-strong"}`}>
            {scrolling ? "▶ RODANDO" : "⏸ PAUSADO"}
          </span>
          <span className="text-tp-foreground/30 text-[10px]">⏱ {timerDisplay}</span>
        </div>
      </div>

      {/* Controls - Desktop */}
      <div className="tp-ctrl-bar mt-5 hidden md:flex items-center gap-3 bg-tp-control backdrop-blur-[20px] px-7 py-3 rounded-[20px] border border-tp-accent/20 shadow-[0_8px_32px_hsl(var(--tp-shadow))]">
        <div className="flex items-center gap-1">
          <button onClick={() => sendCommand("fontSize", Math.max(20, fontSize - 5))} className={`${tpControlBtnClasses} px-2.5 py-1.5 text-[11px] font-bold gap-0.5`}>
            <Minus size={10} /> A
          </button>
          <span className="text-[10px] text-tp-foreground/30 min-w-[30px] text-center">{fontSize}px</span>
          <button onClick={() => sendCommand("fontSize", Math.min(120, fontSize + 5))} className={`${tpControlBtnClasses} px-2.5 py-1.5 text-[11px] font-bold gap-0.5`}>
            <Plus size={10} /> A
          </button>
        </div>
        <div className="w-px h-6 bg-tp-border-subtle" />
        <div className="flex items-center gap-2">
          <Type size={12} className="text-tp-foreground/30" />
          <input type="range" min={0} max={10} value={speed}
            onChange={(e) => sendCommand("speed", Number(e.target.value))}
            className="tp-speed-slider w-[120px] h-1 accent-tp-accent" />
          <span className="text-[10px] text-tp-muted min-w-[14px]">{speed}</span>
        </div>
        <div className="w-px h-6 bg-tp-border-subtle" />
        <button onClick={() => sendCommand("toggle")} className={`border-none rounded-full w-12 h-12 cursor-pointer flex items-center justify-center transition-all ${
          scrolling
            ? "bg-gradient-to-br from-red-500 to-red-700 shadow-[0_4px_16px_rgba(226,74,74,0.4)]"
            : "bg-gradient-to-br from-tp-accent to-tp-accent-hover shadow-[0_4px_16px_hsl(var(--tp-accent)/0.4)]"
        }`}>
          {scrolling ? <Pause size={20} className="text-white" /> : <Play size={20} className="text-white ml-0.5" />}
        </button>
        <div className="w-px h-6 bg-tp-border-subtle" />
        <div className="flex flex-col gap-1">
          <button onClick={() => sendCommand("scrollStep", 80)} title="Scroll para cima" className={`${tpControlBtnClasses} py-1 px-2.5`}>▲</button>
          <button onClick={() => sendCommand("scrollStep", -80)} title="Scroll para baixo" className={`${tpControlBtnClasses} py-1 px-2.5`}>▼</button>
        </div>
        <div className="w-px h-6 bg-tp-border-subtle" />
        <button onClick={() => sendCommand("flipH")} title="Inverter H"
          className={`${tpControlBtnClasses} ${flipH ? tpControlBtnActiveClasses : ""}`}>
          <FlipHorizontal2 size={14} className={flipH ? "text-tp-accent" : "text-tp-muted-strong"} />
        </button>
        <button onClick={() => sendCommand("flipV")} title="Inverter V"
          className={`${tpControlBtnClasses} ${flipV ? tpControlBtnActiveClasses : ""}`}>
          <FlipVertical2 size={14} className={flipV ? "text-tp-accent" : "text-tp-muted-strong"} />
        </button>
        <div className="w-px h-6 bg-tp-border-subtle" />
        <button onClick={() => sendCommand("reset")} title="Reiniciar" className={tpControlBtnClasses}>
          <RotateCcw size={14} className="text-tp-muted-strong" />
        </button>
        <div className="w-px h-6 bg-tp-border-subtle" />
        <button onClick={() => setShowSetup(true)} title="Carregar texto"
          className={`${tpControlBtnClasses} ${showSetup ? tpControlBtnActiveClasses : ""}`}>
          <Settings size={14} className="text-tp-accent" />
        </button>
      </div>

      {/* Controls - Mobile */}
      <div className="md:hidden mt-4 w-full max-w-[95vw] flex flex-col gap-3 px-2">
        {/* Play/Pause + Scroll row */}
        <div className="flex items-center justify-center gap-3">
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("scrollStep", 80); }} onClick={() => sendCommand("scrollStep", 80)}
            className="w-12 h-12 rounded-xl bg-tp-foreground/[0.08] border border-tp-border-subtle flex items-center justify-center text-tp-foreground text-lg active:scale-95 transition-transform">▲</button>
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("toggle"); }} onClick={() => sendCommand("toggle")}
            className={`border-none rounded-full w-16 h-16 flex items-center justify-center transition-all active:scale-95 ${
              scrolling
                ? "bg-gradient-to-br from-red-500 to-red-700 shadow-[0_4px_16px_rgba(226,74,74,0.4)]"
                : "bg-gradient-to-br from-tp-accent to-tp-accent-hover shadow-[0_4px_16px_hsl(var(--tp-accent)/0.4)]"
            }`}>
            {scrolling ? <Pause size={28} className="text-white" /> : <Play size={28} className="text-white ml-0.5" />}
          </button>
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("scrollStep", -80); }} onClick={() => sendCommand("scrollStep", -80)}
            className="w-12 h-12 rounded-xl bg-tp-foreground/[0.08] border border-tp-border-subtle flex items-center justify-center text-tp-foreground text-lg active:scale-95 transition-transform">▼</button>
        </div>

        {/* Speed slider */}
        <div className="flex items-center justify-center gap-3 bg-tp-control backdrop-blur-[20px] px-4 py-2.5 rounded-2xl border border-tp-accent/20">
          <Type size={14} className="text-tp-foreground/30" />
          <span className="text-[10px] text-tp-muted">Vel</span>
          <input type="range" min={0} max={10} value={speed}
            onChange={(e) => sendCommand("speed", Number(e.target.value))}
            className="flex-1 h-1.5 accent-tp-accent" />
          <span className="text-xs text-tp-muted font-bold min-w-[16px] text-center">{speed}</span>
        </div>

        {/* Action buttons grid */}
        <div className="grid grid-cols-5 gap-2">
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("fontSize", Math.max(20, fontSize - 5)); }} onClick={() => sendCommand("fontSize", Math.max(20, fontSize - 5))}
            className="h-11 rounded-xl bg-tp-foreground/[0.08] border border-tp-border-subtle flex items-center justify-center text-tp-foreground text-xs font-bold gap-1 active:scale-95 transition-transform">
            <Minus size={12} /> A
          </button>
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("fontSize", Math.min(120, fontSize + 5)); }} onClick={() => sendCommand("fontSize", Math.min(120, fontSize + 5))}
            className="h-11 rounded-xl bg-tp-foreground/[0.08] border border-tp-border-subtle flex items-center justify-center text-tp-foreground text-xs font-bold gap-1 active:scale-95 transition-transform">
            <Plus size={12} /> A
          </button>
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("flipH"); }} onClick={() => sendCommand("flipH")}
            className={`h-11 rounded-xl border flex items-center justify-center active:scale-95 transition-transform ${flipH ? "bg-tp-accent/20 border-tp-border text-tp-accent" : "bg-tp-foreground/[0.08] border-tp-border-subtle text-tp-muted-strong"}`}>
            <FlipHorizontal2 size={16} />
          </button>
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("flipV"); }} onClick={() => sendCommand("flipV")}
            className={`h-11 rounded-xl border flex items-center justify-center active:scale-95 transition-transform ${flipV ? "bg-tp-accent/20 border-tp-border text-tp-accent" : "bg-tp-foreground/[0.08] border-tp-border-subtle text-tp-muted-strong"}`}>
            <FlipVertical2 size={16} />
          </button>
          <button onTouchEnd={(e) => { e.preventDefault(); sendCommand("reset"); }} onClick={() => sendCommand("reset")}
            className="h-11 rounded-xl bg-tp-foreground/[0.08] border border-tp-border-subtle flex items-center justify-center text-tp-muted-strong active:scale-95 transition-transform">
            <RotateCcw size={16} />
          </button>
        </div>

        {/* Font size indicator + Load text */}
        <div className="flex items-center justify-center gap-3">
          <span className="text-[10px] text-tp-foreground/30">{fontSize}px</span>
          <button onTouchEnd={(e) => { e.preventDefault(); setShowSetup(true); }} onClick={() => setShowSetup(true)}
            className="flex-1 h-11 rounded-xl bg-tp-accent/20 border border-tp-accent/40 flex items-center justify-center gap-2 text-tp-accent text-xs font-semibold active:scale-95 transition-transform">
            <Settings size={14} /> Carregar Texto
          </button>
        </div>
      </div>

      {/* Back + Message buttons */}
      <div className="mt-4 flex items-center gap-3">
        <button onClick={onBack} className="bg-transparent border border-tp-border-subtle rounded-[10px] px-5 py-2 cursor-pointer text-tp-muted text-[11px] flex items-center gap-1.5">
          <LogOut size={12} /> Voltar
        </button>
        <button onClick={() => setShowMessagePopup(true)} className="bg-transparent border border-tp-border-subtle rounded-[10px] px-5 py-2 cursor-pointer text-tp-accent text-[11px] flex items-center gap-1.5 hover:border-tp-accent transition-colors">
          <MessageSquare size={12} /> Mandar Mensagem
        </button>
      </div>

      {/* Setup Modal */}
      {showSetup && (
        <>
          <div onClick={() => setShowSetup(false)} className="fixed inset-0 bg-black/60 z-[90]" />
          <div onClick={(e) => e.stopPropagation()} className="tp-setup-modal fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-h-[75vh] bg-gradient-to-br from-tp-surface to-tp-surface-light border border-tp-border z-[100] p-7 rounded-2xl flex flex-col shadow-[0_24px_64px_hsl(var(--tp-shadow))] overflow-hidden" style={{ width: "min(650px, 85%)" }}>
            <h3 className="m-0 mb-1 text-tp-foreground text-base font-bold">
              Carregar Texto no Teleprompter
            </h3>
            <p className="m-0 mb-4 text-tp-muted text-xs">
              Selecione um roteiro salvo ou cole um texto manualmente
            </p>

            <div className="flex gap-2 mb-4">
              <button onClick={() => setTab("roteiros")} className={`rounded-lg px-4 py-2 cursor-pointer text-xs font-semibold transition-all border ${tab === "roteiros" ? "bg-tp-accent/20 border-tp-accent/40 text-tp-accent" : "bg-transparent border-tp-border-subtle text-tp-muted-strong"}`}>
                <FileText size={12} className="inline mr-1.5 align-[-2px]" />
                Roteiros Salvos
              </button>
              <button onClick={() => setTab("manual")} className={`rounded-lg px-4 py-2 cursor-pointer text-xs font-semibold transition-all border ${tab === "manual" ? "bg-tp-accent/20 border-tp-accent/40 text-tp-accent" : "bg-transparent border-tp-border-subtle text-tp-muted-strong"}`}>
                Texto Manual
              </button>
            </div>

            {tab === "roteiros" ? (
              <div className="flex-1 flex flex-col min-h-0">
                {roteiros.length === 0 ? (
                  <p className="text-tp-muted-strong text-[13px] text-center py-10">
                    Nenhum roteiro encontrado.
                  </p>
                ) : (
                  <>
                    <div className="flex-1 overflow-y-auto rounded-[10px] border border-tp-border-subtle mb-3">
                      {roteiros.map((r) => {
                        const isSelected = selectedRoteiroId === r.id;
                        return (
                          <button
                            key={r.id}
                            onClick={() => setSelectedRoteiroId(r.id)}
                            className={`w-full text-left px-3.5 py-3 border-none cursor-pointer transition-all flex flex-col gap-0.5 border-b border-b-tp-foreground/[0.06] ${isSelected ? "bg-tp-accent/15" : "bg-transparent hover:bg-tp-foreground/[0.04]"}`}
                          >
                            <div className="flex items-center gap-2">
                              <span className={`text-[13px] font-semibold ${isSelected ? "text-tp-accent" : "text-tp-foreground"}`}>
                                {r.programa_nome || "Sem programa"}
                              </span>
                              {r.numero_roteiro && (
                                <span className="text-tp-foreground/30 text-[11px]">#{r.numero_roteiro}</span>
                              )}
                            </div>
                            <span className="text-tp-foreground/[0.35] text-[11px]">
                              {r.data_programa} {r.horario ? `· ${r.horario}` : ""} {r.titulo ? `· ${r.titulo}` : ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <button
                      onClick={handleLoadRoteiro}
                      disabled={!selectedRoteiroId}
                      className={`rounded-[10px] px-6 py-2.5 font-bold text-[13px] self-start transition-all border-none ${
                        selectedRoteiroId
                          ? "bg-gradient-to-br from-tp-accent to-tp-accent-hover text-white cursor-pointer"
                          : "bg-tp-foreground/5 text-tp-foreground/30 cursor-not-allowed"
                      }`}
                    >
                      CARREGAR ROTEIRO
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col">
                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Cole o texto aqui..."
                  className="flex-1 min-h-[180px] bg-black/30 text-tp-foreground border border-tp-border-subtle p-3.5 rounded-[10px] resize-none text-sm leading-relaxed outline-none focus:border-tp-accent/50"
                />
                <button
                  onClick={handleLoadManual}
                  disabled={!inputText.trim()}
                  className={`mt-3 rounded-[10px] px-6 py-2.5 font-bold text-[13px] self-start border-none ${
                    inputText.trim()
                      ? "bg-gradient-to-br from-tp-accent to-tp-accent-hover text-white cursor-pointer"
                      : "bg-tp-foreground/5 text-tp-foreground/30 cursor-not-allowed"
                  }`}
                >
                  CARREGAR TEXTO
                </button>
              </div>
            )}

            <button
              onClick={() => setShowSetup(false)}
              className="mt-3 bg-transparent text-tp-muted border border-tp-border-subtle rounded-[10px] px-4 py-2 cursor-pointer text-xs self-start"
            >
              Cancelar
            </button>
          </div>
        </>
      )}

      {/* Message Popup Overlay */}
      {showMessagePopup && (user||local) && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center">
          <TpMessage user={user??undefined} sendLocal={local?message=>local.send({event:"tp-message",payload:message}):undefined} onBack={() => setShowMessagePopup(false)} />
        </div>
      )}
    </div>
  );
}
