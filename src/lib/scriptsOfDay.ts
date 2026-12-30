/** The scripts in the three lists of the page Roteiros: the grid of today, the scheduled ones and the other days. */
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export type ScriptRow = Record<string, any> & { id: string };
type Program = { id: string; nome: string; estudio: string; horario_inicio: string; horario_fim: string; dias_semana: string[] | string | null };
export type ScriptItem = { titulo: string; subtitulo?: string; imagemUrl?: string; imagemArte?: boolean; resumo?: string; texto_materia?: string; legenda?: string; fonte?: string };
type Podcast = { tituloTarja?: string; introducao?: string; perguntas?: string[]; concluindo?: string };
export type ScriptParts = { blocks: { noticias: ScriptItem[] }[]; people: { nome: string }[]; podcast: Podcast | null; subtitle: boolean };
export type DayRow = { key: string; name: string; programId: string; start: string; end: string; script: ScriptRow | null; scheduled: boolean; onAir: boolean; changed: boolean; detail: string; note: string; state: { text: string; color: "green" | "blue" | "amber" | "gray" } };

export function scriptParts(row: ScriptRow | null): ScriptParts {
  let data = row?.participantes ?? {};
  try { for (let turn = 0; turn < 2 && typeof data === "string"; turn++) data = JSON.parse(data); } catch { data = {}; }
  if (Array.isArray(data)) data = data.some((b: { noticias?: unknown }) => b?.noticias) ? { blocos: data } : { participantes: data };
  const list = (value: unknown) => Array.isArray(value) ? value.filter(Boolean) : [];
  return { blocks: list(data?.blocos).map((b: { noticias?: unknown }) => ({ noticias: list(b.noticias) as ScriptItem[] })), people: list(data?.participantes), podcast: data?.podcastData?.tituloTarja || list(data?.podcastData?.perguntas).length ? data.podcastData : null, subtitle: data?.headlineSettings?.subtitleEnabled !== false };
}
const plain = (value: unknown) => String(value ?? "").replace(/^PROGRAMA EXPRESS\s*[-—]\s*/i, "").normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
const DAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const time = (value: unknown) => /^\d{1,2}:\d{2}/.test(String(value ?? "")) ? String(value).slice(0, 5).padStart(5, "0") : "";
const clock = (value: string | Date) => new Date(value).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;
const localDay = (date: Date) => date.toLocaleDateString("en-CA");
export const isFm = (studio: unknown) => { const name = plain(studio); return !name.includes("podcast") && (name.includes("fm") || name.includes("estudio principal") || name === "principal"); };

export function scriptOfDay(programs: Program[], scripts: ScriptRow[], scheduled: ScriptRow[], now = new Date()): Record<"hoje" | "agendados" | "anteriores", DayRow[]> {
  const today = localDay(now), short = DAYS[now.getDay()], used = new Set<string>();
  const live = scripts.filter(r => !r.agendado_para_envio), programOf = (r: ScriptRow) => programs.find(p => p.id === r.programa_id && plain(p.nome) === plain(r.programa_nome)) ?? programs.find(p => plain(p.nome) === plain(r.programa_nome));
  // One file for the station: the last script sent is the one the vMix shows.
  const sent = live.filter(r => r.xml_pushed_at && isFm(r.estudio)).sort((a, b) => Date.parse(b.xml_pushed_at) - Date.parse(a.xml_pushed_at))[0];
  const make = (key: string, program: Program | undefined, script: ScriptRow | null, isScheduled = false): DayRow => {
    const parts = scriptParts(script), blocks = parts.blocks.map(b => b.noticias.filter(n => n.titulo?.trim()).length), total = blocks.reduce((a, b) => a + b, 0), day = String(script?.data_programa ?? "").slice(0, 10), at = script?.agendado_para_envio ? new Date(script.agendado_para_envio) : null;
    const onAir = Boolean(script && !isScheduled && sent?.id === script.id), changed = onAir && Date.parse(script!.updated_at) - Date.parse(script!.xml_pushed_at) > 4000, old = Boolean(day && day < today), brief = day ? `${day.slice(8, 10)}/${day.slice(5, 7)}` : "";
    const state: DayRow["state"] = at ? { text: `${localDay(at) === today ? "" : at.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " "}${clock(at)}`, color: "blue" } : onAir ? { text: "No vMix", color: "green" } : !script || !total && !parts.podcast ? { text: "Vazio", color: "gray" } : old ? { text: `De ${brief}`, color: "amber" } : { text: "Pronto", color: "blue" };
    const used = blocks.filter(Boolean).length;
    return { key, name: program?.nome || String(script?.programa_nome ?? "Programa"), programId: program?.id ?? "", start: time(program?.horario_inicio || script?.horario), end: time(program?.horario_fim), script, scheduled: isScheduled, onAir, changed, state,
      detail: total ? `${count(total, "notícia", "notícias")} em ${count(used, "bloco", "blocos")}` : parts.podcast ? count((parts.podcast.perguntas ?? []).filter(Boolean).length, "pergunta", "perguntas") : "Ainda sem notícias",
      note: at ? "Vai sozinho ao vMix nesse horário" : changed ? "Mudou depois do envio" : onAir ? `Enviado ${localDay(new Date(script!.xml_pushed_at)) === today ? "" : `em ${new Date(script!.xml_pushed_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} `}às ${clock(script!.xml_pushed_at)}` : script?.updated_at && (total || parts.podcast) ? `Salvo em ${new Date(script.updated_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${clock(script.updated_at)}` : "" };
  };
  const runs = programs.filter(p => { const days = plain(Array.isArray(p.dias_semana) ? p.dias_semana.join(" ") : p.dias_semana); return !days || days.split(/[\s,;-]+/).some(day => day.startsWith(short)); });
  // Only the programmes that have a script: the others are chosen in "Novo roteiro".
  const hoje = runs.flatMap(program => { const script = live.find(r => !used.has(r.id) && programOf(r)?.id === program.id) ?? null; if (!script) return []; used.add(script.id); return [make("programa:" + program.id, program, script)]; });
  // A script made today stays in today's list even when its programme is not in the grid.
  for (const r of live) if (!used.has(r.id) && (String(r.data_programa ?? "").slice(0, 10) === today || r.id === sent?.id)) { used.add(r.id); hoje.push(make("roteiro:" + r.id, programOf(r), r)); }
  hoje.sort((a, b) => (a.start || "99").localeCompare(b.start || "99") || a.name.localeCompare(b.name));
  return { hoje, agendados: scheduled.map(r => make("agendado:" + r.id, programOf(r), r, true)), anteriores: live.filter(r => !used.has(r.id)).map(r => make("roteiro:" + r.id, programOf(r), r)) };
}
