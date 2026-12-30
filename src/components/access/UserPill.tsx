import { useEffect, useState } from "react";
import { SWITCH_PERSON } from "./DayGate";
import { Avatar, type PeopleState } from "./parts";

/** Who is using this House Mix, in the top bar. Touching it changes the person. Without a name yet, the e-mail stays. */
export default function UserPill({ email, badge }: { email: string; badge?: string | null }) {
  const team = window.houseMixDesktop?.teamAccess, [state, setState] = useState<PeopleState | null>(null);
  useEffect(() => {
    if (!team || badge === "Online") return;
    let live = true;
    const read = () => void team({ op: "people" }).then(value => { if (live) setState(value as PeopleState); }, () => {});
    // The session of the programmes opens a moment after this bar.
    read(); const soon = window.setTimeout(read, 4000), timer = window.setInterval(read, 60_000);
    window.addEventListener("housemix:person-changed", read);
    return () => { live = false; window.clearTimeout(soon); window.clearInterval(timer); window.removeEventListener("housemix:person-changed", read); };
  }, [team, badge]);
  const person = state?.mine?.person, principal = badge === "P", mark = person && !principal ? null : badge;
  const inner = <>{person ? <><Avatar person={person} size={26}/><span className="truncate text-[13px] font-bold text-white">{person.name}</span></> : <span className="truncate text-xs font-semibold tracking-tight text-slate-300/85">{email}</span>}
    {mark && <span aria-label={principal ? "Computador principal" : mark} className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0055ff] px-1 text-[10px] font-extrabold leading-none text-white">{mark}</span>}</>;
  const look = "relative hidden sm:flex max-w-[280px] items-center gap-2 select-none shrink-0 rounded-full px-3 py-2", border = { border: "1px solid rgba(255,255,255,0.16)", background: "transparent", ...(person ? { padding: "5px 14px 5px 6px" } : {}), textTransform: "none" as const };
  return state ? <button type="button" className={look} style={border} title={`${email}. Trocar de pessoa`} onClick={() => window.dispatchEvent(new Event(SWITCH_PERSON))}>{inner}</button> : <div className={look} style={border} title={`Conectado como: ${email}`}>{inner}</div>;
}
