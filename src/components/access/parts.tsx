import { useRef, useState, type ReactNode } from "react";
import { Camera, Check, Database, Eye, EyeOff, Loader2 } from "lucide-react";
import HouseMixBrandLogo from "@/components/HouseMixBrandLogo";
import "./access.css";

export type Person = { id: string; name: string; color: string; photo: string | null; place?: string };
export type StationPc = { id: string; code: string; label: string; primary: boolean; profile: string | null; outside: boolean; place: string; asks: boolean; known: boolean; person: Person | null; mine?: boolean; online?: boolean };
export type PeopleState = { station: string; mine: StationPc | null; principal: { place: string; name: string } | null; people: Person[] };
export type PersonForm = { name: string; place: string; color: string; photo: string | null };

export const COLORS: [name: string, color: string][] = [["Verde", "#0a7d5a"], ["Rosa", "#b4235a"], ["Laranja", "#8a5200"], ["Roxo", "#6b3fd4"], ["Azul", "#1f5fbf"]];
export const initials = (name: string) => { const parts = name.trim().split(/\s+/).filter(Boolean); return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase(); };
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export function Avatar({ person, size = 48 }: { person: { name: string; color: string; photo?: string | null }; size?: number }) {
  return <span className="acx-avatar" aria-hidden="true" style={{ width: size, height: size, background: person.color, fontSize: Math.round(size * .36) }}>{person.photo ? <img src={person.photo} alt=""/> : initials(person.name)}</span>;
}
export const Logo = () => <HouseMixBrandLogo desktop className="acx-logo"/>;
export function Steps({ now, names = ["Entrar", "Este computador", "Conexão"] }: { now: number; names?: string[] }) {
  return <ol className="acx-steps" aria-label="Etapas">{names.map((name, index) => <li key={name} aria-current={index + 1 === now ? "step" : undefined} data-done={index + 1 < now ? "" : undefined}><b>{index + 1 < now ? <Check size={15} strokeWidth={3}/> : index + 1}</b>{name}</li>)}</ol>;
}
export function Page({ top, title, sub, children, foot }: { top?: ReactNode; title?: ReactNode; sub?: ReactNode; children?: ReactNode; foot?: ReactNode }) {
  return <div className="acx-page"><div className="acx-top"><Logo/>{top}</div><div className="acx-body">{title && <div><h1>{title}</h1>{sub && <p className="acx-sub">{sub}</p>}</div>}{children}</div>{foot && <div className="acx-foot">{foot}</div>}</div>;
}
export const Main = ({ busy, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) => <button data-nexo-skip="" type="button" {...rest} disabled={busy || rest.disabled} className="acx-main">{busy && <Loader2 size={19} className="animate-spin"/>}{children}</button>;
export const Link = (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button data-nexo-skip="" type="button" {...props} className="acx-link"/>;
export function Field({ label, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) { return <label className="acx-field">{label}<input spellCheck={false} {...rest}/></label>; }
export function PasswordField({ label = "Senha", ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const [seen, setSeen] = useState(false);
  return <label className="acx-field">{label}<span className="acx-pass"><input {...rest} type={seen ? "text" : "password"}/><button data-nexo-skip="" type="button" className="acx-eye" aria-label={seen ? "Ocultar senha" : "Mostrar senha"} onClick={() => setSeen(value => !value)}>{seen ? <EyeOff size={20}/> : <Eye size={20}/>}</button></span></label>;
}
export type RowState = "ok" | "now" | "wait" | "bad";
const SAYS: Record<RowState, string> = { ok: "Pronto", now: "Fazendo agora", wait: "Esperando", bad: "Não respondeu" };
export const Row = ({ state, children, says }: { state: RowState; children: ReactNode; says?: string }) => <div className="acx-row" data-state={state}><b>{state === "ok" ? <Check size={18} strokeWidth={3}/> : state === "bad" ? "!" : null}</b><span>{children}</span><small>{says ?? SAYS[state]}</small></div>;
export const LinkDraw = ({ me, place, principal, bad }: { me: ReactNode; place: ReactNode; principal?: string; bad?: boolean }) => <div className="acx-link-draw" data-bad={bad ? "" : undefined}><div>{me}<small>{place}</small></div><i><b>{bad ? "!" : <Check size={24} strokeWidth={3}/>}</b></i><div><span className="acx-db"><Database size={44} strokeWidth={1.6}/></span>Principal<small>{principal}</small></div></div>;

/** A photo of any size becomes a small square: it only has to be seen as an avatar. */
export async function squarePhoto(file: File): Promise<string> {
  const image = await createImageBitmap(file), side = Math.min(image.width, image.height), canvas = document.createElement("canvas"); canvas.width = canvas.height = 256;
  // Portraits: the face is in the upper part.
  canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, image.height > image.width ? (image.height - side) * .25 : 0, side, side, 0, 0, 256, 256); image.close();
  for (const quality of [.86, .7, .5]) { const url = canvas.toDataURL("image/webp", quality), text = url.startsWith("data:image/webp") ? url : canvas.toDataURL("image/jpeg", quality); if (text.length < 47_000) return text; }
  throw new Error("photo_large");
}
/** Name, place and avatar of who uses this computer. */
export function PersonFields({ value, onChange, code }: { value: PersonForm; onChange: (value: PersonForm) => void; code?: string }) {
  const file = useRef<HTMLInputElement>(null), [error, setError] = useState("");
  return <div className="acx-person"><figure><Avatar person={{ ...value, name: value.name || "?" }} size={176}/>{value.name || "Seu nome"}{code && <small className="acx-live">{code}</small>}</figure>
    <div><Field label="Seu nome" value={value.name} maxLength={24} autoFocus onChange={event => onChange({ ...value, name: event.target.value })}/><Field label="Onde fica este computador" value={value.place} maxLength={30} placeholder="Estúdio, Recepção, Produção" onChange={event => onChange({ ...value, place: event.target.value })}/>
      <div className="acx-field">Seu avatar<div className="acx-looks"><button data-nexo-skip="" type="button" className="acx-photo" onClick={() => value.photo ? onChange({ ...value, photo: null }) : file.current?.click()}><Camera size={21}/>{value.photo ? "Tirar a foto" : "Usar uma foto"}</button>
        {!value.photo && COLORS.map(([name, color]) => <button key={color} type="button" className="acx-color" aria-label={name} aria-pressed={value.color === color} style={{ background: color }} onClick={() => onChange({ ...value, color })}/>)}</div>
        <input ref={file} type="file" accept="image/*" hidden onChange={event => { const picked = event.target.files?.[0]; event.target.value = ""; setError(""); if (picked) void squarePhoto(picked).then(photo => onChange({ ...value, photo }), () => setError("Não consegui abrir esta imagem. Escolha outra foto.")); }}/>
        {error && <p role="alert" className="acx-error">{error}</p>}</div></div></div>;
}
