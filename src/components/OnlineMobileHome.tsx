import { LogOut } from "lucide-react";
import { TEAM_MODULES } from "@/lib/teamAccess";

/** House Mix Online in a phone: the functions of this access, in large buttons. */
export default function OnlineMobileHome({ station, access, pages, song, onOpen, onSignOut }: { station: string; access: string; pages: Set<string>; song?: string; onOpen: (page: string) => void; onSignOut: () => void }) {
  const groups = TEAM_MODULES.map(({ group, items }) => ({ group, items: items.map(([key, name]) => [key === "atendimento" ? "chatbot" : key, name] as const).filter(([key]) => pages.has(key)) })).filter(({ items }) => items.length);
  return <div className="absolute inset-0 z-[55] overflow-y-auto bg-[#050914] pb-10 text-white" style={{ fontFamily: "'Montserrat', sans-serif" }}>
    <header className="flex items-center gap-3 bg-[#05f] px-5 pb-4" style={{ paddingTop: "calc(18px + env(safe-area-inset-top))" }}>
      <div className="min-w-0 flex-1"><strong className="block truncate text-lg font-extrabold" style={{ color: "#fff" }}>{station}</strong><span className="block truncate text-sm" style={{ color: "#fff" }}>{access}</span></div>
      <button type="button" onClick={onSignOut} aria-label="Sair" className="grid h-11 w-11 place-items-center rounded-full hover:bg-white/15"><LogOut size={20} color="#fff"/></button>
    </header>
    {song && <p className="mx-5 mt-5 truncate text-[15px] text-[#d8e2f4]"><span className="text-[#9fb2d0]">No ar: </span><b>{song}</b></p>}
    {groups.map(({ group, items }) => <section key={group} className="px-5 pt-6">
      <h2 className="mb-2.5 text-[15px] font-bold text-[#9fb2d0]">{group}</h2>
      <div className="grid grid-cols-2 gap-2.5">{items.map(([key, name]) => <button key={key} type="button" className="hmo-tile" onClick={() => onOpen(key)}>{name}</button>)}</div>
    </section>)}
    {!groups.length && <p className="px-5 pt-8 text-[15px] text-[#b9c7dd]">Este acesso não tem funções liberadas para uso fora da rádio.</p>}
  </div>;
}
