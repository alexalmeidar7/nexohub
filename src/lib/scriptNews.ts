import { stationZone } from "@/lib/stationZone";
import { supabase } from "@/integrations/supabase/client";
import { applyHeadlines, SHORT_LIMIT, type Headlines } from "./newsHeadlines";
import { normalizeHeadlineSettings } from "./roteiroImportSettings";
import { noticiasComCampoFixo, subtituloDaEscalada } from "../../supabase/functions/_shared/roteiroNoticias.ts";
import { isFmRoteiroStudio, publishDesktopRoteiro } from "./desktopRoteiroPublish";
import { localStation } from "./localSupabase";

/** The script as a page: used by the teleprompter, the agenda and the printed copy. One place, for the editor and for the Auto Pauta. */
type Person = { nome: string; cargo?: string; instagram?: string };
type ScriptNews = { titulo: string; subtitulo?: string; imagemUrl?: string; resumo?: string; texto_materia?: string; link?: string; escalada?: boolean };
type Block = { noticias: ScriptNews[] };
export const scriptPeopleHtml = (people: Person[]) => people.length ? `<h3 style="font-weight:bold;margin-top:16px;">👥 PARTICIPANTES</h3><ul>${people.map(p => `<li><strong>${p.nome}</strong>${p.cargo ? ` — ${p.cargo}` : ""}${p.instagram ? ` (@${p.instagram.replace("@", "")})` : ""}</li>`).join("")}</ul>` : "";
export const scriptTitleHtml = (program: string) => `<h2 style="text-align:center;font-weight:bold;">PROGRAMA EXPRESS — ${program}</h2>`;
export function scriptNewsHtml(opening: { titulo: string }[], blocks: Block[]): string {
  let html = "";
  if (opening.length) html += `<h3 style="font-weight:bold;margin-top:16px;">📢 ESCALADA</h3><ul>${opening.map(e => `<li><strong>${e.titulo}</strong></li>`).join("")}</ul>`;
  blocks.forEach((b, bi) => {
    html += `<h3 style="font-weight:bold;margin-top:16px;">📺 BLOCO ${bi + 1}</h3>`;
    b.noticias.forEach((n, ni) => {
      if (!n.titulo) return;
      html += `<div data-news-item="true" style="margin-bottom:12px;"><p><strong>Notícia ${ni + 1}:</strong> ${n.titulo}</p>`;
      if (n.resumo) html += `<p style="margin-top:4px;font-size:0.9em;opacity:0.9;">${n.resumo}</p>`;
      if (n.texto_materia) html += `<div style="margin-top:8px;padding:8px;background:#f8fafc;border-left:4px solid #3b82f6;font-size:0.95em;line-height:1.6;">${n.texto_materia.replace(/\n/g, "<br/>")}</div>`;
      if (n.imagemUrl) html += `<p><em>Imagem:</em> <a href="${n.imagemUrl}">${n.imagemUrl}</a></p>`;
      html += "</div>";
    });
  });
  return html;
}
export const scriptTicker = (blocks: Block[]) => blocks.flatMap(b => b.noticias.filter(n => n.titulo?.trim()).map(n => n.titulo.trim())).join("  •  ");

const escXml = (value: string | null | undefined) => String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
type Podcast = { tituloTarja: string; subtituloTarja: string; introducao: string; perguntas: string[]; concluindo: string; apoioImagens: string[]; apoioVideos: string[] };
/** The file the vMix reads (roteiro.xml), the same from the editor and from the Auto Pauta. */
export function scriptXml({ program, studio, start, end, people, opening, blocks, fixed, subtitle, podcast }: { program: string; studio: string; start?: string | null; end?: string | null; people: Person[]; opening: { titulo: string; imagemUrl?: string }[]; blocks: Block[]; fixed: string; subtitle: boolean; podcast?: Podcast }): string {
  const now = new Date(), clock = now.toLocaleTimeString("pt-BR", { timeZone: stationZone(), hour: "2-digit", minute: "2-digit", hour12: false }), begins = start?.slice(0, 5) || clock, ends = end?.slice(0, 5) || "";
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<programaExpress>\n`;
  xml += `  <programa>${escXml(program)}</programa>\n  <estudio>${escXml(studio)}</estudio>\n  <data>${now.toLocaleDateString("en-CA", { timeZone: stationZone() })}</data>\n  <horario>${begins}</horario>\n  <hora>${begins}</hora>\n  <hora_inicio>${begins}</hora_inicio>\n`;
  if (ends) xml += `  <hora_fim>${ends}</hora_fim>\n`;
  xml += `  <horario_geracao>${clock}</horario_geracao>\n  <atualizado_em>${now.toISOString()}</atualizado_em>\n`;
  if (people.length > 0) { xml += `  <participantes>\n`; people.forEach((p) => { xml += `    <item>\n      <nome>${escXml(p.nome)}</nome>\n      <cargo>${escXml(p.cargo)}</cargo>\n      <instagram>${escXml(p.instagram)}</instagram>\n    </item>\n`; }); xml += `  </participantes>\n`; }
  if (podcast) {
    xml += `  <roteiro>\n`;
    xml += `    <tituloTarja>${escXml(podcast.tituloTarja)}</tituloTarja>\n`;
    xml += `    <subtituloTarja>${escXml(podcast.subtituloTarja)}</subtituloTarja>\n`;
    xml += `    <introducao>${escXml(podcast.introducao)}</introducao>\n`;
    xml += `    <perguntas>\n`;
    podcast.perguntas.filter(p => p.trim()).forEach((p, i) => { xml += `      <pergunta ordem="${i + 1}">${escXml(p)}</pergunta>\n`; });
    xml += `    </perguntas>\n`;
    xml += `    <concluindo>${escXml(podcast.concluindo)}</concluindo>\n`;
    if (podcast.apoioImagens.some(u => u.trim())) { xml += `    <apoioImagens>\n`; podcast.apoioImagens.filter(u => u.trim()).forEach(u => { xml += `      <imagem>${escXml(u)}</imagem>\n`; }); xml += `    </apoioImagens>\n`; }
    if (podcast.apoioVideos.some(u => u.trim())) { xml += `    <apoioVideos>\n`; podcast.apoioVideos.filter(u => u.trim()).forEach(u => { xml += `      <video>${escXml(u)}</video>\n`; }); xml += `    </apoioVideos>\n`; }
    xml += `  </roteiro>\n`;
  } else {
    if (opening.length > 0) { xml += `  <escalada>\n`; opening.forEach((e, i) => { xml += `    <item ordem="${i + 1}">\n      <titulo>${escXml(e.titulo)}</titulo>\n      <imagem>${escXml(e.imagemUrl)}</imagem>\n      <subtitulo>${escXml(subtitle ? subtituloDaEscalada(blocks, e.titulo) : "")}</subtitulo>\n    </item>\n`; }); xml += `  </escalada>\n`; }
    blocks.forEach((b, bi) => { xml += `  <bloco numero="${bi + 1}">\n`; noticiasComCampoFixo((b?.noticias || []).map(n => ({ ...n, imagemUrl: n.imagemUrl || "", escalada: Boolean(n.escalada) })), fixed, bi === 0).forEach((n, ni) => { if (!n?.titulo) return; xml += `    <noticia ordem="${ni + 1}">\n      <titulo>${escXml(n.titulo)}</titulo>\n      <subtitulo>${escXml(subtitle ? n.subtitulo : "")}</subtitulo>\n      <imagem>${escXml(n.imagemUrl)}</imagem>\n      <resumo>${escXml(n.resumo || "")}</resumo>\n      <texto_materia>${escXml(n.texto_materia || "")}</texto_materia>\n      <escalada>${n.escalada}</escalada>\n    </noticia>\n`; }); xml += `  </bloco>\n`; });
  }
  return xml + `</programaExpress>`;
}

export type ScriptProgram = { id: string; nome: string; estudio: string; tipo_programa?: string | null; horario_inicio?: string | null; horario_fim?: string | null; dias_semana?: string[] | string | null; apresentadores_ids?: string[] | null; apresentador_id?: string | null; ativo?: boolean };
export type ScriptState = { id: string; date: string; blocks: number[]; } | null;
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const table = (name: string) => (supabase as unknown as { from: (table: string) => any }).from(name);
const parse = (value: unknown): Record<string, unknown> => { try { let next = value; for (let turn = 0; turn < 2 && typeof next === "string"; turn++) next = JSON.parse(next); return next && typeof next === "object" && !Array.isArray(next) ? next as Record<string, unknown> : {}; } catch { return {}; } };
const blocksOf = (data: Record<string, unknown>): Block[] => Array.isArray(data.blocos) ? data.blocos.map(b => ({ ...(b as Block), noticias: Array.isArray((b as Block)?.noticias) ? (b as Block).noticias.filter(Boolean) : [] })) : [];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: stationZone() });

export async function scriptPrograms(): Promise<ScriptProgram[]> {
  const { data, error } = await table("programas").select("*").order("horario_inicio"); if (error) throw new Error(error.message);
  return (data as ScriptProgram[]).filter(p => p.nome && p.ativo !== false && !/^podcast$/i.test((p.estudio ?? "").trim()));
}
async function current(program: ScriptProgram) {
  const { data, error } = await table("roteiros").select("*").eq("programa_nome", program.nome).eq("estudio", program.estudio).is("agendado_para_envio", null).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data as (Record<string, unknown> & { id: string }) | null;
}
/** The programme of the script the vMix reads now. */
export async function shownInVmix(slug: string): Promise<string> {
  const file = await Promise.resolve(window.houseMixDesktop?.readXml?.(slug, "roteiro.xml")).catch(() => "");
  return typeof file === "string" && file ? new DOMParser().parseFromString(file, "application/xml").querySelector("programaExpress > programa")?.textContent?.trim() ?? "" : "";
}
/** How many news each block of the program's script has now. Null: it has no script yet. */
export async function scriptState(program: ScriptProgram): Promise<ScriptState> {
  const row = await current(program); if (!row) return null;
  return { id: row.id, date: String(row.data_programa ?? "").slice(0, 10), blocks: blocksOf(parse(row.participantes)).map(b => b.noticias.filter(n => n.titulo?.trim()).length) };
}
export type NewsForScript = { titulo: string; subtitulo?: string; resumo?: string; texto_materia?: string; imagemUrl?: string; imagemArte?: boolean; imagemSite?: string; link?: string; legenda?: string; fonte?: string; manchetes?: Headlines; tituloAuto?: string; subtituloAuto?: string; tituloBase?: string };
/** Puts an approved news in the script of a program, creating the script when there is none. */
export async function sendToScript(news: NewsForScript, program: ScriptProgram, { block, opening, clear }: { block: number; opening: boolean; clear: boolean }): Promise<{ id: string; onAir: string }> {
  const row = await current(program), data = parse(row?.participantes), settings = normalizeHeadlineSettings(row ? data.headlineSettings : { titleLimit: SHORT_LIMIT, subtitleLimit: 160, subtitleEnabled: true });
  let blocks = blocksOf(data), people = Array.isArray(data.participantes) ? data.participantes as Person[] : [], first = Array.isArray(data.escaladaList) ? data.escaladaList as ScriptNews[] : [];
  if (clear) { blocks = blocks.map(() => ({ noticias: [] })); first = []; }
  if (!clear && news.link && blocks.some(b => b.noticias.some(n => n.link === news.link))) throw new Error("Esta notícia já está no roteiro deste programa.");
  while (blocks.length <= block) blocks.push({ noticias: [] });
  const ready = applyHeadlines({ titulo: news.titulo, subtitulo: news.subtitulo, imagemUrl: news.imagemUrl ?? "", imagemArte: news.imagemArte, imagemSite: news.imagemSite, resumo: news.resumo, texto_materia: news.texto_materia, link: news.link, legenda: news.legenda, fonte: news.fonte, manchetes: news.manchetes, tituloAuto: news.tituloAuto, subtituloAuto: news.subtituloAuto, tituloBase: news.tituloBase, escalada: opening }, settings) as ScriptNews;
  // The empty line a new block starts with leaves when the first news enters.
  blocks[block] = { ...blocks[block], noticias: [...blocks[block].noticias.filter(n => n.titulo?.trim() || n.texto_materia?.trim() || n.link), ready] };
  if (opening && !first.some(e => e.titulo === ready.titulo)) first = [...first.filter(e => e.titulo?.trim()), { titulo: ready.titulo, imagemUrl: ready.imagemUrl ?? "" }];
  if (!row) {
    const ids = program.apresentadores_ids?.length ? program.apresentadores_ids : program.apresentador_id ? [program.apresentador_id] : [];
    if (ids.length) { const { data: list } = await table("apresentadores").select("*").in("id", ids); people = ((list ?? []) as (Person & { id: string; categoria?: string })[]).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).map(p => ({ nome: p.nome, cargo: p.cargo || (p.categoria === "Apresentador" ? "Locutor / Apresentador" : p.categoria || "Locutor"), instagram: p.instagram ? "@" + p.instagram.replace(/^@/, "") : "" })); }
  }
  // The vMix has one file for the whole station. While it shows the script of another programme, that one stays there.
  const station = localStation(), desktop = window.houseMixDesktop, fm = Boolean(station && desktop && isFmRoteiroStudio(program.estudio)), shown = fm ? await shownInVmix(station!.slug) : "";
  const publishes = fm && (!shown || shown === program.nome.trim()); let onAir = publishes ? "" : shown;
  const now = new Date().toISOString(), saved = { programa_nome: program.nome, programa_id: program.id, estudio: program.estudio, tipo_programa: program.tipo_programa || row?.tipo_programa || "Jornalístico", data_programa: today(),
    horario: String(program.horario_inicio ?? row?.horario ?? "").slice(0, 5) || new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), status: "feito", agendado_para_envio: null, xml_pushed_at: publishes ? now : row?.xml_pushed_at ?? null, updated_at: now,
    conteudo_html: scriptTitleHtml(program.nome) + scriptPeopleHtml(people) + scriptNewsHtml(first, blocks), tickertitulos: scriptTicker(blocks),
    participantes: JSON.stringify({ ...data, headlineSettings: settings, blocos: blocks, participantes: people, escaladaList: first, campoFixo: data.campoFixo ?? "" }) };
  const id = row?.id ?? crypto.randomUUID();
  const { error } = row ? await table("roteiros").update(saved).eq("id", id) : await table("roteiros").insert({ id, titulo: `PROGRAMA EXPRESS — ${program.nome}`, subtitulo: `express_xml::local_${id}`, ...saved });
  if (error) throw new Error(/conflict/i.test(error.message) ? "O roteiro mudou em outro computador. Tente de novo." : error.message);
  window.dispatchEvent(new CustomEvent("nexohub:roteiros-updated", { detail: { roteiro: { id, titulo: `PROGRAMA EXPRESS — ${program.nome}`, ...row, ...saved } } }));
  if (publishes) try {
    await publishDesktopRoteiro(station!.slug, program.estudio, scriptXml({ program: program.nome, studio: program.estudio, start: program.horario_inicio, end: program.horario_fim, people, opening: first as { titulo: string }[], blocks, fixed: String(data.campoFixo ?? ""), subtitle: settings.subtitleEnabled }), now, saved.conteudo_html, saved.horario, station!.owner);
  } catch (error) { console.warn("[Roteiro] Salvo, mas o arquivo do vMix não foi escrito:", error); onAir = "?"; }
  return { id, onAir };
}
