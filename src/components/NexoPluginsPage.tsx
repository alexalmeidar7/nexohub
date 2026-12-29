import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { compareVersions, HMD_RELEASES_API, knownChanges, parseDesktopReleases, type DesktopRelease, type SeparateModule } from "@/lib/desktopRelease";

type Kept = { version: string; size: number; savedAt: string };
type Computer = { current: string; kept: Kept[]; paused: boolean };
const day = (value?: string) => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
const asTyped = (element: HTMLElement | null) => element?.style.setProperty("text-transform", "none", "important");
const colored = (name: string, value: string) => (element: HTMLElement | null) => { element?.style.setProperty(name, value, "important"); if (element?.tagName === "H2") element.style.setProperty("font-family", "Montserrat, sans-serif", "important"); };
const copy = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success("Link copiado."), () => toast.error("Não foi possível copiar."));
const open = (url: string) => void window.open(url, "_blank", "noopener,noreferrer");

const MODULES: { name: SeparateModule; title: string; about: string; color: string; notes: string[] }[] = [
  { name: "vmix", title: "House Mix vMix Control", about: "Só o controle do vMix.", color: "#0b3a9e", notes: ["Os botões e os programas são os mesmos do computador principal.", "Dentro ou fora da rádio, o comando chega ao vMix pelo computador principal.", "A prévia do estúdio aparece na rede da rádio."] },
  { name: "player", title: "House Mix Player", about: "Só o player da rádio, para o computador.", color: "#0f766e", notes: ["Toca os canais de áudio e vídeo da rádio.", "Mostra a música, o programa e quem está no ar.", "Bom para a recepção ou para quem acompanha de fora."] },
];
export default function NexoPluginsPage({ onOpenAccess }: { onOpenAccess?: () => void } = {}) {
  const versions = window.houseMixDesktop?.versions;
  const [computer, setComputer] = useState<Computer | null>(null);
  const [releases, setReleases] = useState<DesktopRelease[] | null>(null);
  const [asking, setAsking] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => versions?.({ op: "list" }).then(value => setComputer(value as Computer), () => {}), [versions]);
  useEffect(() => { void reload(); }, [reload]);
  // Asked again while the page is open (it may stay minimized for days), and soon after a failure.
  useEffect(() => {
    let active = true, timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      let next = 300_000;
      try {
        const response = await fetch(HMD_RELEASES_API, { headers: { Accept: "application/vnd.github+json" }, cache: "no-cache", signal: AbortSignal.timeout(12_000) });
        if (!response.ok) throw new Error("releases");
        const list = parseDesktopReleases(await response.json()); if (active) setReleases(list);
      } catch { next = 60_000; if (active) setReleases(before => before ?? []); }
      if (active) timer = setTimeout(() => void ask(), next);
    };
    void ask();
    return () => { active = false; clearTimeout(timer); };
  }, []);
  // The program's own search for updates: the same version that the notice at the top offers.
  const [offer, setOffer] = useState<{ status: string; version?: string; percent?: number } | null>(null);
  useEffect(() => {
    const desktop = window.houseMixDesktop; if (!versions || !desktop?.getUpdateStatus) return;
    let live = true; void desktop.getUpdateStatus().then(value => { if (live) setOffer(value); }, () => {});
    const off = desktop.onUpdateStatus?.(value => setOffer(value)); return () => { live = false; off?.(); };
  }, [versions]);
  const offered = offer?.version && ["available", "downloading", "downloaded"].includes(offer.status) ? offer.version : "";
  const newest = releases?.[0], installed = computer?.current ?? "";
  const next = computer ? [newest?.version ?? "", offered].filter(item => item && compareVersions(item, installed) > 0).sort(compareVersions).pop() ?? "" : "";
  // A newer version comes first, in large; without one, the version of this computer.
  const current = next || installed || newest?.version || "", shown = releases?.find(item => item.version === current), keptNow = computer?.kept.some(item => item.version === current);
  const changes = shown?.changes.length ? shown.changes : knownChanges(current);
  // Two others: the ones kept in this computer first, then the published ones.
  const others = [...(computer?.kept ?? []).map(item => ({ version: item.version, date: item.savedAt, kept: true, url: "" })),
    ...(next && !computer?.kept.some(item => item.version === installed) ? [{ version: installed, date: "", kept: true, url: "" }] : []),
    ...(releases ?? []).filter(item => item.version !== installed && !computer?.kept.some(kept => kept.version === item.version)).map(item => ({ version: item.version, date: item.publishedAt, kept: false, url: item.downloadUrl }))]
    .filter(item => item.version !== current).sort((a, b) => compareVersions(b.version, a.version)).slice(0, 2);
  // The Locutor has its own version: the same one may come in several House Mix releases.
  const locutores = (releases ?? []).filter(item => item.locutorDownloadUrl).map(item => ({ ...item, version: item.locutorVersion ?? item.version }))
    .filter((item, index, all) => all.findIndex(other => other.version === item.version) === index), locutor = locutores[0];
  const change = async () => {
    setBusy(true);
    try { await versions!({ op: "change", version: asking }); }
    catch { setBusy(false); setAsking(""); toast.error("Não foi possível trocar de versão. O House Mix continua como está."); }
  };
  const white = "rounded-full bg-white px-7 py-3.5 text-[15px] font-extrabold disabled:opacity-60", soft = "rounded-full px-6 py-3.5 text-[15px] font-extrabold text-white", small = "rounded-full bg-[#eaf0fa] px-4 py-2 text-[13px] font-bold text-[#0a2540] hover:bg-[#dbe6f7]";
  return <section className="space-y-5 p-1 text-[#0a2540] sm:p-3" aria-label="Downloads">
    {computer?.paused && <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-6 py-4 text-sm text-amber-950"><p className="min-w-[240px] flex-1">A atualização automática está pausada porque você voltou de versão.</p>
      <button type="button" ref={asTyped} className="rounded-full bg-[#0055ff] px-5 py-2.5 text-[13px] font-bold text-white" onClick={() => void versions!({ op: "resume" }).then(() => { toast.success("Atualização automática ligada."); void reload(); }, () => toast.error("Não foi possível ligar agora."))}>Ligar de novo</button></div>}
    <article className="grid overflow-hidden rounded-3xl bg-white lg:grid-cols-[minmax(380px,44%)_1fr]" aria-label="House Mix Desktop">
      <div ref={colored("background", "#0055ff")} className="keep-white flex min-h-[380px] flex-col px-8 py-8 text-white">
        <h2 ref={colored("color", "#fff")} className="text-[30px] font-extrabold leading-[1.1] tracking-[-.5px]">House Mix Desktop</h2><p ref={colored("color", "#fff")} className="mt-1.5 text-[15px]">O sistema completo da rádio.</p>
        <p ref={colored("color", "#fff")} className="mt-auto text-[56px] font-extrabold leading-none tracking-[-2px]">{current || "…"}</p>
        <p ref={colored("color", "#fff")} className="mb-6 mt-2 text-[15px]">{next ? `Versão nova. Neste computador está a ${installed}.` : computer ? `Instalada neste computador.${releases?.length ? " É a mais nova." : ""}` : releases ? "Versão mais nova." : "Consultando…"}</p>
        <div className="flex flex-wrap gap-2.5">
          {offered === current && next && <button type="button" ref={element => { asTyped(element); colored("color", "#0055ff")(element); colored("background", "#fff")(element); }} className={white} disabled={offer?.status === "downloading"} onClick={() => void window.houseMixDesktop?.installUpdate()}>{offer?.status === "downloading" ? `Baixando ${offer.percent ?? 0}%` : "Atualizar agora"}</button>}
          <button type="button" ref={element => { asTyped(element); const second = Boolean(next && offered === current); colored("color", second ? "#fff" : "#0055ff")(element); colored("background", second ? "rgba(255,255,255,.16)" : "#fff")(element); }} className={white} disabled={!shown && !keptNow}
            onClick={() => keptNow ? void versions!({ op: "save", version: current }).then(saved => { if (saved) toast.success("Instalador salvo."); }, () => toast.error("Não foi possível salvar o instalador.")) : shown && open(shown.downloadUrl)}>Baixar instalador</button>
          {shown && <button type="button" ref={element => { asTyped(element); colored("background", "rgba(255,255,255,.16)")(element); }} className={soft} onClick={() => copy(shown.downloadUrl)}>Copiar link</button>}</div>
      </div>
      <div className="px-8 pb-6 pt-7">
        <h3 className="text-base font-extrabold">O que mudou na {current || "versão atual"}</h3>
        {changes.length ? <ul className="mb-6 mt-2.5 list-disc space-y-1.5 pl-5 text-[14.5px] leading-relaxed text-slate-700">{changes.map(item => <li key={item}>{item}</li>)}</ul> : <p className="mb-6 mt-2.5 text-sm text-slate-600">{releases ? "Sem notas para esta versão." : "Consultando…"}</p>}
        <h3 className="text-base font-extrabold">Outras versões</h3>
        {!others.length && <p className="mt-2 text-sm text-slate-600">Aparecem aqui a partir da próxima atualização. O House Mix guarda sempre as duas anteriores neste computador.</p>}
        {others.map(item => <div key={item.version} className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-200 pt-3"><b className="w-24 text-lg font-extrabold">{item.version}</b><span className="min-w-[160px] flex-1 text-[13.5px] text-slate-600">{item.version === installed ? "Instalada neste computador" : `${day(item.date)}, ${item.kept ? "guardada neste computador" : "disponível na internet"}`}</span>
          {item.version === installed ? null : item.kept ? <button type="button" ref={asTyped} className={small} onClick={() => setAsking(item.version)}>{compareVersions(item.version, installed) < 0 ? "Voltar para esta" : "Ir para esta"}</button> : <button type="button" ref={asTyped} className={small} onClick={() => open(item.url)}>Baixar</button>}</div>)}
        {others.length > 0 && <p className="mt-4 text-[13px] text-slate-600">Voltar de versão não apaga nada do banco da rádio.</p>}
      </div>
    </article>
    <article className="grid overflow-hidden rounded-3xl bg-white lg:grid-cols-[minmax(380px,44%)_1fr]" aria-label="House Mix Locutor">
      <div ref={colored("background", "#6d28d9")} className="flex min-h-[340px] flex-col px-8 py-8 text-white">
        <h2 ref={colored("color", "#fff")} className="text-[30px] font-extrabold leading-[1.1] tracking-[-.5px]">House Mix Locutor</h2><p ref={colored("color", "#fff")} className="mt-1.5 text-[15px]">Só o módulo do locutor, para o computador do estúdio.</p>
        <p ref={colored("color", "#fff")} className="mt-auto text-[56px] font-extrabold leading-none tracking-[-2px]">{locutor?.version ?? (current && compareVersions(current, "1.0.133") >= 0 ? current : "…")}</p><p ref={colored("color", "#fff")} className="mb-6 mt-2 text-[15px]">{locutor ? "Na rádio, funciona sem internet. Fora dela, pela internet." : releases ? "O link aparece aqui quando a versão for publicada." : "Consultando…"}</p>
        <div className="flex flex-wrap gap-2.5"><button type="button" ref={element => { asTyped(element); colored("color", "#6d28d9")(element); colored("background", "#fff")(element); }} className={white} disabled={!locutor} onClick={() => locutor && open(locutor.locutorDownloadUrl!)}>Baixar instalador</button>
          {locutor && <button type="button" ref={element => { asTyped(element); colored("background", "rgba(255,255,255,.16)")(element); }} className={soft} onClick={() => copy(locutor.locutorDownloadUrl!)}>Copiar link</button>}</div>
      </div>
      <div className="px-8 pb-6 pt-7">
        <h3 className="text-base font-extrabold">Como ligar no estúdio</h3>
        <ol className="mb-5 mt-2.5 list-decimal space-y-1.5 pl-5 text-[14.5px] leading-relaxed text-slate-700"><li>Instale no computador do locutor.</li><li>Entre com o e-mail, a senha e a chave do Locutor.</li><li>Os dados vêm do computador principal, dentro ou fora da rádio.</li></ol>
        {onOpenAccess && <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 py-3"><p className="min-w-[200px] flex-1 text-[13.5px] text-slate-600"><b className="block text-[15px] text-[#0a2540]">E-mail e chave do Locutor</b>Em Configurações, Acesso de equipe</p><button type="button" ref={asTyped} className={small} onClick={onOpenAccess}>Abrir acessos</button></div>}
        <h3 className="mt-3 text-base font-extrabold">Versões anteriores</h3>
        {locutores.length < 2 ? <p className="mt-2 text-sm text-slate-600">Aparecem aqui a partir da próxima atualização do Locutor.</p> : locutores.slice(1, 3).map(item => <div key={item.version} className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-200 pt-3"><b className="w-24 text-lg font-extrabold">{item.version}</b><span className="flex-1 text-[13.5px] text-slate-600">{day(item.locutorPublishedAt)}</span><button type="button" ref={asTyped} className={small} onClick={() => open(item.locutorDownloadUrl!)}>Baixar</button></div>)}
      </div>
    </article>
    <div className="grid gap-5 lg:grid-cols-2">{MODULES.map(item => {
      const list = (releases ?? []).flatMap(release => release.modules?.[item.name] ?? []).filter((value, index, all) => all.findIndex(other => other.version === value.version) === index), latest = list[0];
      return <article key={item.name} className="flex flex-col overflow-hidden rounded-3xl bg-white" aria-label={item.title}>
        <div ref={colored("background", item.color)} className="flex min-h-[270px] flex-col px-8 py-7 text-white">
          <h2 ref={colored("color", "#fff")} className="text-[26px] font-extrabold leading-[1.1]">{item.title}</h2><p ref={colored("color", "#fff")} className="mt-1.5 text-[15px]">{item.about}</p>
          <p ref={colored("color", "#fff")} className="mb-5 mt-auto text-[46px] font-extrabold leading-none tracking-[-1px]">{latest?.version ?? "…"}</p>
          <div className="flex flex-wrap gap-2.5"><button type="button" ref={element => { asTyped(element); colored("color", item.color)(element); colored("background", "#fff")(element); }} className={white} disabled={!latest} onClick={() => latest && open(latest.downloadUrl)}>Baixar instalador</button>
            {latest && <button type="button" ref={element => { asTyped(element); colored("background", "rgba(255,255,255,.18)")(element); }} className={soft} onClick={() => copy(latest.downloadUrl)}>Copiar link</button>}</div></div>
        <div className="flex-1 px-8 py-6"><ul className="list-disc space-y-1.5 pl-5 text-[14.5px] leading-relaxed text-slate-700">{item.notes.map(note => <li key={note}>{note}</li>)}</ul>
          {onOpenAccess && <button type="button" ref={asTyped} className={small + " mt-4"} onClick={onOpenAccess}>Ver e-mail e chave</button>}
          {!latest && releases && <p className="mt-4 text-[13.5px] text-slate-600">O link aparece aqui quando a versão for publicada.</p>}
          {list.slice(1, 3).map(old => <div key={old.version} className="mt-3 flex items-center gap-4 border-t border-slate-200 pt-3"><b className="w-20 font-extrabold">{old.version}</b><span className="flex-1 text-[13.5px] text-slate-600">{day(old.publishedAt)}</span><button type="button" ref={asTyped} className={small} onClick={() => open(old.downloadUrl)}>Baixar</button></div>)}</div>
      </article>; })}</div>
    {asking && createPortal(<div role="dialog" aria-modal="true" aria-label={`Trocar para a versão ${asking}`} className="fixed inset-0 z-[10000] grid place-items-center bg-[#050914]/70 p-6 text-[#0a2540]"><div className="w-full max-w-[560px] rounded-3xl bg-white px-8 py-7">
      <h3 className="mb-2 text-xl font-extrabold">{compareVersions(asking, installed) < 0 ? "Voltar" : "Ir"} para a versão {asking}?</h3><p className="mb-5 text-[15px] text-slate-700">O House Mix fecha, instala a {asking} e abre de novo. Os dados da rádio continuam como estão.{compareVersions(asking, installed) < 0 ? " A atualização automática fica pausada até você ligar de novo." : ""}</p>
      <div className="flex flex-wrap gap-2.5"><button type="button" disabled={busy} className="inline-flex items-center gap-2 rounded-full bg-[#0055ff] px-6 py-3 text-sm font-extrabold text-white disabled:opacity-60" onClick={() => void change()}>{busy && <Loader2 size={15} className="animate-spin"/>}{compareVersions(asking, installed) < 0 ? "Voltar" : "Ir"} para a {asking}</button><button type="button" disabled={busy} className="rounded-full bg-[#eaf0fa] px-6 py-3 text-sm font-extrabold" onClick={() => setAsking("")}>Cancelar</button></div></div></div>, document.body)}
  </section>;
}
