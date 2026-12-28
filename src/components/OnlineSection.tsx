import { Loader2, MonitorSmartphone } from "lucide-react";
import { TEAM_NAMES, teamOf, type TeamDevice, type TeamList } from "@/lib/teamAccess";

const REASONS: Record<string, string> = {
  offline: "Sem internet agora. Tento de novo sozinho.", site: "O site da Nexo não respondeu. Tento de novo sozinho.", site_key: "Falta a chave do Cloudflare no site da Nexo.",
  station: "Esta rádio ainda não foi autorizada na gestão da Nexo.", network: "A internet da rádio não deixou abrir o caminho. Tento de novo sozinho.", closed: "O caminho fechou. Tento de novo sozinho.",
  listener: "Outro programa está usando a porta 8793 neste computador.", program_missing: "Falta uma parte do programa. Instale de novo a versão mais nova.",
};
export function onlineStatus(online: NonNullable<TeamList["online"]>): [text: string, color: string] {
  if (!online.enabled) return ["Desligado. Ninguém entra de fora da rádio.", "text-slate-600"];
  if (online.state === "on") return ["Ligado e funcionando", "text-emerald-700"];
  if (online.state === "error") return [REASONS[online.reason ?? ""] ?? "Não abriu agora. Tento de novo sozinho.", "text-amber-800"];
  return ["Ligando, leva até um minuto", "text-slate-600"];
}
export function lastUse(value: string | null | undefined, now = new Date()) {
  const at = value ? new Date(value) : null;
  if (!at || Number.isNaN(at.getTime())) return "ainda não usado";
  const day = (date: Date) => date.toLocaleDateString("en-CA"), yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (now.getTime() - at.getTime() < 180_000) return "usando agora";
  return day(at) === day(now) ? `usado hoje às ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : day(at) === day(yesterday) ? "usado ontem" : `usado em ${at.toLocaleDateString("pt-BR")}`;
}
/** The switch of the House Mix Online and the devices that ask or have access from outside the station. */
export default function OnlineSection({ list, busy, act }: { list: TeamList; busy: string; act: (name: string, value: { op: "approve" | "refuse" | "remove" | "online"; id?: string; open?: boolean }, done: string) => Promise<boolean> }) {
  const online = list.online;
  if (!online) return null;
  const [status, color] = onlineStatus(online), plain = (node: HTMLElement | null) => node?.style.setProperty("text-transform", "none", "important");
  const about = (item: TeamDevice & { email: string | null; waiting: boolean }) => { const profile = teamOf(item.email); return `${profile ? TEAM_NAMES[profile].name : "Login da rádio"}, ${item.waiting ? "pediu para entrar" : lastUse(item.used)}`; };
  const link = "min-h-[40px] px-1 text-[14px] font-bold text-[#0055ff] hover:text-[#003fc0] disabled:opacity-40";
  return <section aria-label="House Mix Online">
    <div className="mb-4 flex items-center gap-5"><div className="min-w-0 flex-1">
      <h3 ref={plain} className="scroll-mt-4 text-lg font-extrabold">House Mix Online</h3>
      <p role="status" className={"text-sm font-semibold " + color}>{status}</p>
      <p className="mt-1 text-sm text-slate-600">Para usar fora da rádio, no celular ou no computador, em <b style={{ textTransform: "none" }}>housemix.nexobrasil.net</b>. Cada aparelho só entra depois que você autoriza.</p></div>
      <button type="button" role="switch" aria-checked={online.enabled} aria-label="House Mix Online" disabled={Boolean(busy)} onClick={() => void act("online", { op: "online", open: !online.enabled }, online.enabled ? "House Mix Online desligado." : "House Mix Online ligado.")}
        className="relative h-8 w-[58px] shrink-0 rounded-full transition-colors disabled:opacity-60" ref={node => node?.style.setProperty("background", online.enabled ? "#0055ff" : "#94a3b8", "important")}>
        {busy === "online" ? <Loader2 size={18} color="#fff" className="absolute left-5 top-[7px] animate-spin"/> : <span className="absolute top-1 h-6 w-6 rounded-full transition-[left]" style={{ left: online.enabled ? 30 : 4, background: "#fff" }}/>}</button></div>
    <div className="space-y-2">{list.devices.map(item => <div key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-white px-5 py-3.5">
      <MonitorSmartphone size={22} className="shrink-0 text-[#0055ff]"/><div className="min-w-[180px] flex-1"><strong ref={plain} className="block text-[15px]">{item.label}</strong><span ref={plain} className="text-[14px] text-slate-600">{about(item)}</span></div>
      {item.waiting ? <button type="button" disabled={Boolean(busy)} onClick={() => void act("approve", { op: "approve", id: item.id }, "Aparelho autorizado.")} className="h-10 rounded-full bg-[#0055ff] px-5 text-[14px] font-bold text-white hover:bg-[#0047d4] disabled:opacity-60"><span ref={node => node?.style.setProperty("color", "#fff", "important")}>Autorizar</span></button>
        : <span className="text-[14px] font-semibold text-emerald-700">Autorizado</span>}
      <button type="button" ref={plain} disabled={Boolean(busy)} className={link} onClick={() => void act("remove", { op: item.waiting ? "refuse" : "remove", id: item.id }, item.waiting ? "Aparelho recusado." : "Aparelho removido.")}>{item.waiting ? "Recusar" : "Remover"}</button></div>)}</div>
  </section>;
}
