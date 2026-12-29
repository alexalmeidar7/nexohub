import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Pointer } from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, List, X } from "lucide-react";
import { isShortcut, pressVmixKey, typing, vmixKeysState } from "@/lib/vmixKeys";
import { VMIX_POINTS_EVENT } from "@/lib/vmixInteractionAudit";
import type { LocalLocutorRequest } from "@/lib/localLocutor";
import "./vmix-keyboard.css";

export type Shortcut = { id: string; nome: string; shortcut: string; category?: string };
const KINDS = [["1", "Completo"], ["2", "Teclas grandes"], ["3", "Mesa de corte"]] as const;
const F_ROW = Array.from({ length: 12 }, (_, index) => "F" + (index + 1)), ROWS = ["1234567890-=", "QWERTYUIOP[]", "ASDFGHJKLÇ~", "ZXCVBNM,.;/"].map(row => [...row]);
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* only the choice of this computer */ } };
const PLACE = "housemix:locutor-teclado-lugar", KIND = "housemix:locutor-teclado-tipo";
const isCamera = (item: Shortcut) => /^c[aâ]m/i.test(item.category ?? "") || /^c[aâ]m/i.test(item.nome);
const order = (a: Shortcut, b: Shortcut) => { const keys = [...F_ROW, ...ROWS.flat()], at = (item: Shortcut) => { const index = keys.indexOf(item.shortcut.toUpperCase()); return index < 0 ? 999 : index; }; return at(a) - at(b) || a.shortcut.localeCompare(b.shortcut); };

/** Black or white, the one that reads better over the colour of the station. */
export function inkOver(color: string) {
  const hex = /^#([0-9a-f]{6})/i.exec(color.trim())?.[1] ?? "0055ff", [r, g, b] = [0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(part => part <= .03928 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b > .3 ? "#101204" : "#ffffff";
}

/** The keyboard of the vMix in the Locutor: each key is a button of the vMix Control, in this computer or in another of the station. */
export default function VmixKeyboard({ shortcuts, owner, request, onList, onClose }: { shortcuts: Shortcut[]; owner: string; request: LocalLocutorRequest; onList: () => void; onClose: () => void }) {
  const [kind, setKind] = useState(() => { const saved = read(KIND); return KINDS.some(([id]) => id === saved) ? saved! : "1"; });
  const [control, setControl] = useState<boolean | null>(null), [active, setActive] = useState<string | null>(null), [down, setDown] = useState<Set<string>>(() => new Set()), [problem, setProblem] = useState("");
  const [place, setPlace] = useState<{ x: number; y: number } | null>(() => { try { const value = JSON.parse(read(PLACE) ?? "null"); return Number.isFinite(value?.x) && Number.isFinite(value?.y) ? value : null; } catch { return null; } });
  const box = useRef<HTMLElement>(null), drag = useRef<{ x: number; y: number } | null>(null), pressedAt = useRef(0), clear = useRef(0);
  const color = useMemo(() => { const footer = document.querySelector(".nexo-locutor-footer"), value = footer ? getComputedStyle(footer).getPropertyValue("--promo-btn-b").trim() : ""; return value || "#0055ff"; }, []);
  const list = useMemo(() => [...shortcuts].sort(order), [shortcuts]);

  // Always inside the screen, also when the window gets smaller or another keyboard is chosen.
  const inside = useCallback((x: number, y: number) => { const size = box.current?.getBoundingClientRect(), w = size?.width ?? 0, h = size?.height ?? 0; return { x: Math.max(8, Math.min(x, innerWidth - w - 8)), y: Math.max(8, Math.min(y, innerHeight - h - 8)) }; }, []);
  useLayoutEffect(() => {
    const fit = () => setPlace(old => { const size = box.current?.getBoundingClientRect(); if (!size) return old; const next = inside(old?.x ?? (innerWidth - size.width) / 2, old?.y ?? innerHeight - size.height - 84); return old && old.x === next.x && old.y === next.y ? old : next; });
    fit(); addEventListener("resize", fit); return () => removeEventListener("resize", fit);
  }, [inside, kind, list.length]);
  const grab = (event: Pointer<HTMLElement>) => { if ((event.target as HTMLElement).closest("button") || event.button) return; const size = box.current!.getBoundingClientRect(); drag.current = { x: event.clientX - size.left, y: event.clientY - size.top }; event.currentTarget.setPointerCapture(event.pointerId); };
  const move = (event: Pointer<HTMLElement>) => { if (drag.current) setPlace(inside(event.clientX - drag.current.x, event.clientY - drag.current.y)); };
  const drop = () => { if (!drag.current) return; drag.current = null; const size = box.current!.getBoundingClientRect(); keep(PLACE, JSON.stringify({ x: size.left, y: size.top })); };

  useEffect(() => {
    let live = true, timer = 0;
    const look = async () => {
      try { const state = await vmixKeysState(request); if (!live) return; setControl(state.control); if (Date.now() - pressedAt.current > 2500) setActive(state.active); }
      catch { if (live) setControl(false); }
      if (live) timer = window.setTimeout(() => void look(), 2000);
    };
    void look(); return () => { live = false; window.clearTimeout(timer); };
  }, [request]);

  const press = useCallback(async (item: Shortcut) => {
    pressedAt.current = Date.now(); setProblem(""); setActive(item.id); setDown(old => new Set(old).add(item.id));
    window.setTimeout(() => setDown(old => { const next = new Set(old); next.delete(item.id); return next; }), 160);
    const say = (text: string) => { setProblem(text); window.clearTimeout(clear.current); clear.current = window.setTimeout(() => setProblem(""), 6000); };
    try {
      const answer = await pressVmixKey(request, item.id);
      if (answer.points && answer.names?.length) window.dispatchEvent(new CustomEvent(VMIX_POINTS_EVENT, { detail: { id: crypto.randomUUID(), created_at: new Date().toISOString(), user_id: owner, button_id: item.id, points: answer.points, locutor_nome: answer.names[0], locutores: answer.names } }));
      if (answer.state === "offline") { setControl(false); say("O vMix Control não está aberto no computador do vMix."); }
      else if (answer.state !== "done") say(answer.reason || "O vMix Control não confirmou o comando.");
    } catch { say("Sem ligação com o computador da rádio."); }
  }, [request, owner]);
  useEffect(() => () => window.clearTimeout(clear.current), []);
  // The keyboard of this computer works while this one is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || typing(event.target)) return;
      const item = list.find(row => isShortcut(event, row.shortcut)); if (!item) return;
      event.preventDefault(); void press(item);
    };
    addEventListener("keydown", onKey); return () => removeEventListener("keydown", onKey);
  }, [list, press]);

  // A button must not keep the focus: a space or Enter typed after a click would press it again.
  const button = (item: Shortcut) => ({ type: "button" as const, "data-vmix-button": item.id, "data-on": active === item.id || undefined, "data-down": down.has(item.id) || undefined, title: `${item.nome} (${item.shortcut})`,
    onPointerDown: (event: Pointer) => event.preventDefault(), onClick: (event: React.MouseEvent<HTMLButtonElement>) => { event.currentTarget.blur(); void press(item); } });
  const byKey = new Map(list.map(item => [item.shortcut.toUpperCase(), item])), rows = [...(list.some(item => F_ROW.includes(item.shortcut.toUpperCase())) ? [F_ROW] : []), ...ROWS], drawn = new Set(rows.flat());
  const others = list.filter(item => !drawn.has(item.shortcut.toUpperCase()) || byKey.get(item.shortcut.toUpperCase()) !== item), cameras = list.filter(isCamera), rest = list.filter(item => !isCamera(item));

  return createPortal(<section ref={box} className="vk" data-kind={kind} aria-label="Teclado do vMix" style={{ "--vk": color, "--vk-ink": inkOver(color), ...(place ? { left: place.x, top: place.y } : { left: 0, top: 0, visibility: "hidden" }) } as unknown as React.CSSProperties}>
    <header onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} title="Segure aqui para arrastar">
      <GripHorizontal size={18} className="vk-grip" aria-hidden/><strong>Teclado do vMix</strong>
      <span className="vk-link" data-ok={control ?? undefined}><i/>{control === null ? "Procurando o vMix Control" : control ? "Ligado ao vMix Control" : "vMix Control fechado"}</span>
      <span className="vk-space"/>
      <span className="vk-kinds" role="group" aria-label="Tipo de teclado">{KINDS.map(([id, name]) => <button key={id} type="button" aria-pressed={kind === id} title={name} onClick={event => { event.currentTarget.blur(); setKind(id); keep(KIND, id); }}>{id}</button>)}</span>
      <button type="button" onClick={onList}><List size={16}/>Lista</button>
      <button type="button" className="vk-close" onClick={onClose} aria-label="Fechar"><X size={16}/></button>
    </header>
    {problem && <p className="vk-problem" role="alert">{problem}</p>}
    {!list.length ? <p className="vk-empty">Nenhum atalho cadastrado. Coloque um atalho nos botões do vMix Control.</p> :
    kind === "1" ? <div className="vk-full">{rows.map((row, index) => <div key={index} className="vk-row" style={{ paddingLeft: (index - (rows.length - ROWS.length)) > 0 ? (index - (rows.length - ROWS.length)) * 22 : 0 }}>
        {row.map(key => { const item = byKey.get(key); return item ? <button key={key} {...button(item)} className="vk-key"><kbd>{key}</kbd><span>{item.nome}</span></button> : <span key={key} className="vk-key" aria-hidden><kbd>{key}</kbd></span>; })}</div>)}
        {others.length > 0 && <div className="vk-row vk-others">{others.map(item => <button key={item.id} {...button(item)} className="vk-key"><kbd>{item.shortcut}</kbd><span>{item.nome}</span></button>)}</div>}</div> :
    kind === "2" ? <div className="vk-big">{list.map(item => <button key={item.id} {...button(item)}><kbd data-long={item.shortcut.length > 3 || undefined}>{item.shortcut}</kbd><span>{item.nome}</span></button>)}</div> :
    <div className="vk-desk">{cameras.length > 0 && <div><h4>Câmeras</h4><div className="vk-cams">{cameras.map(item => <button key={item.id} {...button(item)}><u/><span>{item.nome}</span><kbd>{item.shortcut}</kbd></button>)}</div></div>}
      {rest.length > 0 && <div><h4>Outros</h4><div className="vk-more">{rest.map(item => <button key={item.id} {...button(item)}><span>{item.nome}</span><kbd>{item.shortcut}</kbd></button>)}</div></div>}</div>}
  </section>, document.body);
}
