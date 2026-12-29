// Pure local renderers for the vMix XML files that the cloud serves through
// serve-xml-enquete, -batalha, -quiz, -tclock-shows, -vmix-live and -geral.
// Inputs use the cloud row shapes, so a contract test can feed the Edge
// Functions and these renderers the same rows and compare the output.
import {selectOnAirProgram, selectRotatingSponsor, sponsorXml} from "../../../supabase/functions/_shared/sponsorRotation.ts";
import {flattenGeralXml} from "../../../supabase/functions/_shared/flattenGeralXml.ts";
import {localCommercialHash} from "./commercial-data.mjs";

const esc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
// serve-xml-tclock-shows does not escape apostrophes.
const escNoApos = value => String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function normTime(value, fallback = "00:00") {
  const [hours, minutes] = String(value ?? fallback).trim().split(":");
  return `${(hours || "0").padStart(2, "0")}:${(minutes || "00").slice(0, 2).padEnd(2, "0")}`;
}

export function zonedClock(now, timezone = "America/Sao_Paulo") {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(now).map(({type, value}) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const [year, month, day] = today.split("-").map(Number);
  return {
    today,
    yesterday: new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10),
    time: `${parts.hour}:${parts.minute}`,
    seconds: `${parts.hour}:${parts.minute}:${parts.second}`,
  };
}

/**
 * Local image references become /v1/programs/media/<hash>, which the desktop
 * publisher materializes as a PNG file. A photo of the internet (Deezer, a site)
 * keeps its address here, and the publisher saves it as a PNG of this computer.
 * `available` lists the hashes present in the station media store.
 */
export function vmixImage(value, available) {
  const original = String(value || "").trim();
  if (!original) return "";
  const hash = localCommercialHash(original);
  if (hash) return !available || available.has(hash) ? `/v1/programs/media/${hash}` : "";
  return /^https?:\/\//i.test(original) ? original : "";
}

const inWindow = (row, time) => {
  const start = normTime(row.horario_inicio, "00:00"), end = normTime(row.horario_fim, "23:59");
  return start <= end ? time >= start && time <= end : time >= start;
};
const byText = key => (a, b) => String(b[key] ?? "").localeCompare(String(a[key] ?? "")) || String(a.id ?? "").localeCompare(String(b.id ?? ""));
const forDay = (rows, field, day, order) => rows.filter(row => String(row[field] ?? "").slice(0, 10) === day).sort(byText(order));

// Today's item in its hours, or yesterday's that goes past midnight.
function scheduled(rows, field, now, order, timezone) {
  const clock = zonedClock(now, timezone);
  return forDay(rows, field, clock.today, order).find(row => inWindow(row, clock.time)) ||
    forDay(rows, field, clock.yesterday, order).find(row => {
      const start = normTime(row.horario_inicio, "00:00"), end = normTime(row.horario_fim, "23:59");
      return start > end && clock.time <= end;
    }) || null;
}
// An old activity left open, without day and hours, never holds the place of the one scheduled for now.
const inPlace = (live, found) => live?.horario_inicio && live?.horario_fim ? live : found || live || null;
export const selectPoll = (rows, now, timezone) => scheduled(rows, "data_enquete", now, "horario_inicio", timezone);
export function selectBattle(rows, now, order = "horario_inicio", timezone = undefined) {
  return scheduled(rows, "data_batalha", now, order, timezone);
}
export function selectQuiz(rows, now, order = "created_at", timezone = undefined) {
  return scheduled(rows, "data_quiz", now, order, timezone);
}
const activeGeneralPoll = selectPoll;

export function renderEnqueteXml({polls = [], live = null, timezone}, now = new Date()) {
  const poll = inPlace(live, selectPoll(polls, now, timezone));
  return `<?xml version="1.0" encoding="UTF-8"?>
<items>
  <enquete>
    <pergunta>${esc(poll ? poll.pergunta ?? "" : "")}</pergunta>
    <resposta1>${esc(poll ? poll.resposta1 ?? "" : "")}</resposta1>
    <resposta2>${esc(poll ? poll.resposta2 ?? "" : "")}</resposta2>
    <resposta3>${esc(poll ? poll.resposta3 ?? "" : "")}</resposta3>
    <resposta4>${esc(poll ? poll.resposta4 ?? "" : "")}</resposta4>
    <resposta_correta>${esc(poll ? poll.resposta_correta ?? 1 : "")}</resposta_correta>
    <horario_inicio>${esc(poll ? poll.horario_inicio ?? "" : "")}</horario_inicio>
    <horario_fim>${esc(poll ? poll.horario_fim ?? "" : "")}</horario_fim>
  </enquete>
</items>`;
}

const percent = value => value !== undefined && value !== null ? `${value}%` : "0%";
export function renderBatalhaXml({battles = [], live = null, stationName = "", available, timezone}, now = new Date()) {
  const battle = inPlace(live, selectBattle(battles, now, "horario_inicio", timezone));
  const field = key => battle ? battle[key] ?? "" : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<items>
  <batalha>
    <emissora>${esc(stationName || "House Mix Emissora")}</emissora>
    <artista1_nome>${esc(field("artista1_nome"))}</artista1_nome>
    <artista1_musica>${esc(field("artista1_musica"))}</artista1_musica>
    <artista1_porcentagem>${esc(battle ? percent(battle.artista1_porcentagem) : "")}</artista1_porcentagem>
    <artista1_imagem>${esc(vmixImage(field("artista1_imagem"), available))}</artista1_imagem>
    <artista2_nome>${esc(field("artista2_nome"))}</artista2_nome>
    <artista2_musica>${esc(field("artista2_musica"))}</artista2_musica>
    <artista2_porcentagem>${esc(battle ? percent(battle.artista2_porcentagem) : "")}</artista2_porcentagem>
    <artista2_imagem>${esc(vmixImage(field("artista2_imagem"), available))}</artista2_imagem>
    <horario_inicio>${esc(field("horario_inicio"))}</horario_inicio>
    <horario_fim>${esc(field("horario_fim"))}</horario_fim>
  </batalha>
</items>`;
}

const correctText = quiz => {
  const answer = Number(quiz.resposta_correta) || 1;
  return answer === 1 ? quiz.resposta1 : answer === 2 ? quiz.resposta2 : answer === 3 ? quiz.resposta3 : quiz.resposta4;
};
const quizFields = ["pergunta", "resposta1", "resposta2", "resposta3", "resposta4", "resposta_correta",
  "resposta_correta_texto", "horario_inicio", "horario_fim", "explicacao", "imagem_resposta"];
export function renderQuizXml({quizzes = [], live = null, available, timezone}, now = new Date()) {
  const quiz = inPlace(live, selectQuiz(quizzes, now, "created_at", timezone));
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<items>\n  <dados>\n';
  if (quiz) {
    const values = {
      pergunta: esc(quiz.pergunta), resposta1: esc(quiz.resposta1), resposta2: esc(quiz.resposta2),
      resposta3: esc(quiz.resposta3 || ""), resposta4: esc(quiz.resposta4 || ""),
      resposta_correta: esc(quiz.resposta_correta || 1), resposta_correta_texto: esc(correctText(quiz) || ""),
      horario_inicio: esc(quiz.horario_inicio || ""), horario_fim: esc(quiz.horario_fim || ""),
      explicacao: esc(quiz.explicacao || ""), imagem_resposta: esc(vmixImage(quiz.imagem_resposta || "", available)),
    };
    for (const key of quizFields) xml += `    <${key}>${values[key]}</${key}>\n`;
  } else {
    for (const key of quizFields) xml += `    <${key}></${key}>\n`;
  }
  return xml + "  </dados>\n</items>";
}

const activePrograms = programs => programs.filter(row => row.ativo === true && !row.deleted_at);
const byStart = direction => (a, b) => direction * String(a.horario_inicio ?? "").localeCompare(String(b.horario_inicio ?? "")) ||
  String(a.id ?? "").localeCompare(String(b.id ?? ""));

/** Reads the fields the cloud takes from the stored tempo.xml. */
export function weatherFields(xml) {
  if (!xml || !xml.includes("<temperatura>")) return null;
  const read = (...tags) => {
    for (const tag of tags) {
      const match = xml.match(new RegExp(`<${tag}>([^<]+)</${tag}>`, "i"));
      if (match) return match[1];
    }
    return "";
  };
  return {
    temperatura: read("temperatura"), descricao: read("descricao"), minima: read("minima"), maxima: read("maxima"),
    umidade: read("humidade", "umidade"), vento: read("vento"), icone_url: read("icone_url", "url_imagem_icone"),
    cidade: read("cidade"),
  };
}

export function renderTclockShowsXml({programs = [], weather = null, city = "", available}, now = new Date()) {
  const list = activePrograms(programs).sort(byStart(1));
  const current = list.length ? list[Math.floor(now.getTime() / 10000) % list.length] : null;
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', "<items>", "  <dados>",
    `    <clima_icone>${escNoApos(weather?.icone_url)}</clima_icone>`,
    `    <clima_temperatura>${escNoApos(weather?.temperatura)}</clima_temperatura>`,
    `    <clima_descricao>${escNoApos(weather?.descricao)}</clima_descricao>`,
    `    <clima_cidade>${escNoApos(city)}</clima_cidade>`,
    `    <programa_nome>${escNoApos(current?.nome || "")}</programa_nome>`,
    `    <programa_descricao>${escNoApos(current?.descricao || "")}</programa_descricao>`,
    `    <programa_thumb>${escNoApos(current && current.thumb ? vmixImage(current.thumb, available) : "")}</programa_thumb>`,
    `    <programa_logo>${escNoApos(current && current.selo ? vmixImage(current.selo, available) : "")}</programa_logo>`,
    "  </dados>", "</items>"];
  return lines.join("\n");
}

const toSeconds = time => {
  const [hour = "0", minute = "0", second = "0"] = String(time ?? "").split(":");
  return Number(hour) * 3600 + Number(minute) * 60 + Number(second);
};
const weekday = (now, timezone = "America/Sao_Paulo") => new Intl.DateTimeFormat("en-US", {timeZone: timezone, weekday: "short"}).format(now);
const dayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export function vmixLiveProgram(programs, now, timezone) {
  const index = {Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6}[weekday(now, timezone)] ?? 0;
  const today = dayNames[index], yesterday = dayNames[(index + 6) % 7];
  const current = toSeconds(zonedClock(now, timezone).seconds);
  const list = activePrograms(programs).filter(row => String(row.estudio ?? "").toLowerCase().includes("fm")).sort(byStart(-1));
  const inRange = row => {
    const start = toSeconds(row.horario_inicio), end = toSeconds(row.horario_fim);
    return end <= start ? current >= start || current < end : current >= start && current < end;
  };
  return list.find(row => toSeconds(row.horario_fim) <= toSeconds(row.horario_inicio) &&
      (row.dias_semana || []).includes(yesterday) && current < toSeconds(row.horario_fim)) ||
    list.find(row => (row.dias_semana || []).includes(today) && inRange(row)) || null;
}

export function renderVmixLiveXml({programs = [], presenters = [], logos = [], music = null, available, timezone}, now = new Date()) {
  const onAir = vmixLiveProgram(programs, now, timezone);
  const presenterId = onAir && ((onAir.apresentadores_ids && onAir.apresentadores_ids[0]) || onAir.apresentador_id);
  const presenter = presenterId ? presenters.find(row => row.id === presenterId) : null;
  const sponsors = onAir ? logos.filter(row => row.programa_id === onAir.id && row.ativo === true && row.excluido === false)
    .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id ?? "").localeCompare(String(b.id ?? ""))) : [];
  const sponsor = sponsors.length ? sponsors[Math.floor(now.getTime() / 10000) % sponsors.length] : null;
  return `<?xml version="1.0" encoding="UTF-8"?>
<vmix_live>
  <programa>
    <id>${esc(onAir?.id || "")}</id>
    <nome>${esc(onAir?.nome || "")}</nome>
    <horario_inicio>${esc(onAir?.horario_inicio || "")}</horario_inicio>
    <horario_fim>${esc(onAir?.horario_fim || "")}</horario_fim>
    <capa>${esc(vmixImage(onAir?.capa || onAir?.thumb || "", available))}</capa>
  </programa>
  <apresentador>
    <nome>${esc(presenter?.nome || "")}</nome>
    <foto>${esc(vmixImage(presenter?.foto || "", available))}</foto>
  </apresentador>
  <musica>
    <titulo>${esc(music?.titulo || "")}</titulo>
    <artista>${esc(music?.artista || "")}</artista>
    <capa>${esc(vmixImage(music?.capa || "", available))}</capa>
    <artista_imagem>${esc(vmixImage(music?.artista_imagem || "", available))}</artista_imagem>
  </musica>
  <patrocinador>
    <nome>${esc(sponsor?.nome || "")}</nome>
    <url>${esc(vmixImage(sponsor?.logo_url || "", available))}</url>
  </patrocinador>
</vmix_live>`;
}

function scriptData(script) {
  if (!script) return {};
  try {
    let raw = script.participantes;
    if (typeof raw === "string") raw = JSON.parse(raw);
    if (typeof raw === "string") raw = JSON.parse(raw);
    return Array.isArray(raw) ? {participantes: raw} : (raw || {});
  } catch { return {}; }
}

/**
 * `music` is {musica, artista, capa, artista_img_url} or null; `curiosity`
 * the text for it; `weatherXml` the last stored tempo.xml.
 */
export function renderGeralXml(state, now = new Date()) {
  const {slug = "", stationName: name = "", stationLogo = "", timezone = "America/Sao_Paulo", programs = [], presenters = [],
    music = null, curiosity = "", weatherXml = "", city = "", scripts = [], battles = [], polls = [], quizzes = [],
    live = {}, news = [], logos = [], available} = state;
  const image = value => vmixImage(value, available);
  const clock = zonedClock(now, timezone);
  const programas = activePrograms(programs).sort(byStart(1));
  const apresentadores = presenters.filter(row => row.ativo === true);
  const onAir = selectOnAirProgram(programas, now, timezone);
  const sponsor = selectRotatingSponsor(logos.filter(row => row.ativo === true && row.excluido === false &&
    row.data_final && row.data_final >= clock.today), onAir?.id || null, now, timezone);
  const battle = inPlace(live.battle, selectBattle(battles, now, "horario_inicio", timezone));
  const poll = inPlace(live.poll, activeGeneralPoll(polls, now, timezone));
  const quiz = inPlace(live.quiz, selectQuiz(quizzes, now, "horario_inicio", timezone));
  const next = onAir && programas.length > 1 ? programas[(programas.indexOf(onAir) + 1) % programas.length] : null;
  const presenterOf = program => {
    const id = program && (program.apresentador_id || (program.apresentadores_ids && program.apresentadores_ids[0]));
    return id ? apresentadores.find(row => row.id === id) || null : null;
  };
  const presenter = presenterOf(onAir), nextPresenter = presenterOf(next);
  const stationName = name || "House Mix Emissora";
  const current = music && (music.musica || music.artista) ? {
    musica: music.musica || "Programação Musical", artista: music.artista || stationName,
    capa: music.capa || "", artista_img_url: music.artista_img_url || "",
  } : {musica: "Programação Musical", artista: stationName, capa: "", artista_img_url: ""};
  const x = [];
  x.push('<?xml version="1.0" encoding="UTF-8"?>', "<geral>", `  <gerado_em>${now.toISOString()}</gerado_em>`);
  x.push("  <estacao>", `    <slug>${esc(slug || "default")}</slug>`, `    <logo_url>${esc(image(stationLogo))}</logo_url>`,
    `    <timezone>${esc(timezone || "America/Sao_Paulo")}</timezone>`, "  </estacao>");
  x.push("  <no_ar>", "    <musica_atual>",
    `      <titulo>${esc(current.musica || "Programação Musical")}</titulo>`,
    `      <artista>${esc(current.artista || stationName)}</artista>`,
    `      <capa_url>${esc(current.capa)}</capa_url>`,
    `      <artista_imagem_url>${esc(current.artista_img_url)}</artista_imagem_url>`,
    `      <curiosidade>${esc(curiosity)}</curiosidade>`,
    `      <texto_completo>${esc(`${current.musica || "Programação"} - ${current.artista || stationName}`)}</texto_completo>`,
    "    </musica_atual>");
  const start = onAir?.horario_inicio || "00:00", end = onAir?.horario_fim || "23:59";
  x.push("    <programa_atual>", `      <nome>${esc(onAir?.nome || "Programação Normal")}</nome>`,
    `      <horario_inicio>${esc(start.slice(0, 5))}</horario_inicio>`, `      <horario_fim>${esc(end.slice(0, 5))}</horario_fim>`,
    `      <horario_formatado>${esc(`${start.slice(0, 5)} às ${end.slice(0, 5)}`)}</horario_formatado>`,
    `      <classificacao_etaria>${esc(onAir?.classificacao_etaria || "Livre")}</classificacao_etaria>`,
    `      <estudio>${esc(onAir?.estudio || "Estúdio FM")}</estudio>`,
    `      <logo_url>${esc(image(onAir?.selo || onAir?.thumb || ""))}</logo_url>`, "    </programa_atual>");
  x.push("    <apresentador_atual>", `      <nome>${esc(presenter?.nome || "Locução da Estação")}</nome>`,
    `      <foto_url>${esc(image(presenter?.foto || ""))}</foto_url>`, `      <instagram>${esc(presenter?.instagram || "")}</instagram>`,
    "    </apresentador_atual>");
  if (next) {
    x.push("    <a_seguir>", "      <ativo>1</ativo>", `      <programa_nome>${esc(next.nome)}</programa_nome>`,
      `      <horario>${esc(`${(next.horario_inicio || "00:00").slice(0, 5)} às ${(next.horario_fim || "23:59").slice(0, 5)}`)}</horario>`,
      `      <locutor_nome>${esc(nextPresenter?.nome || "")}</locutor_nome>`,
      `      <locutor_foto>${esc(image(nextPresenter?.foto || ""))}</locutor_foto>`, "    </a_seguir>");
  } else x.push("    <a_seguir><ativo>0</ativo></a_seguir>");
  x.push("  </no_ar>");
  const weather = weatherFields(weatherXml);
  x.push("  <previsao_tempo>", `    <cidade>${esc(city || "Não informada")}</cidade>`, "    <atual>",
    `      <disponivel>${weather ? 1 : 0}</disponivel>`);
  for (const key of ["temperatura", "descricao", "minima", "maxima", "umidade", "vento", "icone_url"]) {
    x.push(`      <${key}>${weather ? esc(weather[key]) : ""}</${key}>`);
  }
  x.push("    </atual>", "  </previsao_tempo>");
  const script = scripts.find(row => String(row.data_programa || "").slice(0, 10) === clock.today) || null;
  const data = scriptData(script);
  const subtitleOf = item => (data?.headlineSettings?.subtitleEnabled ?? true) ? String(item?.subtitulo ?? "").trim() : "";
  const sameTitle = text => String(text ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");
  const allNews = (Array.isArray(data?.blocos) ? data.blocos : []).flatMap(block => Array.isArray(block?.noticias) ? block.noticias : []);
  const openingSubtitle = title => sameTitle(title) ? subtitleOf(allNews.find(item => sameTitle(item?.titulo) === sameTitle(title) && subtitleOf(item))) : "";
  x.push(`  <roteiro ativo="${script ? "1" : "0"}">`, `    <programa>${esc(script?.programa_nome || "")}</programa>`,
    `    <estudio>${esc(script?.estudio || "")}</estudio>`, `    <data>${esc(script?.data_programa || clock.today)}</data>`,
    `    <horario>${esc(script?.horario || "")}</horario>`, `    <subtitulo>${esc(/^express_xml::/.test(script?.subtitulo || "") ? "" : script?.subtitulo || "")}</subtitulo>`,
    `    <atualizado_em>${esc(script?.updated_at || script?.created_at || "")}</atualizado_em>`,
    `    <publicado_em>${esc(script?.xml_pushed_at || "")}</publicado_em>`, "    <participantes>");
  for (const person of Array.isArray(data.participantes) ? data.participantes : []) {
    x.push("      <participante>", `        <nome>${esc(person.nome || "")}</nome>`, `        <cargo>${esc(person.cargo || "")}</cargo>`,
      `        <instagram>${esc(person.instagram || "")}</instagram>`, "      </participante>");
  }
  x.push("    </participantes>", "    <escalada>");
  (Array.isArray(data.escaladaList) ? data.escaladaList : []).forEach((item, i) => {
    x.push(`      <item ordem="${i + 1}">`, `        <titulo>${esc(typeof item === "string" ? item : item.titulo || "")}</titulo>`,
      `        <imagem_url>${esc(image(typeof item === "string" ? "" : item.imagemUrl || ""))}</imagem_url>`,
      `        <subtitulo>${esc(openingSubtitle(typeof item === "string" ? item : item.titulo))}</subtitulo>`, "      </item>");
  });
  x.push("    </escalada>", "    <blocos>");
  (Array.isArray(data.blocos) ? data.blocos : []).forEach((block, bi) => {
    x.push(`      <bloco numero="${bi + 1}">`);
    (Array.isArray(block.noticias) ? block.noticias : []).forEach((item, ni) => {
      x.push(`        <noticia ordem="${ni + 1}">`, `          <titulo>${esc(item.titulo || "")}</titulo>`);
      x.push(`          <subtitulo>${esc(subtitleOf(item))}</subtitulo>`);
      x.push(`          <imagem_url>${esc(image(item.imagemUrl || ""))}</imagem_url>`,
        `          <escalada>${item.escalada ? "1" : "0"}</escalada>`, "        </noticia>");
    });
    x.push("      </bloco>");
  });
  x.push("    </blocos>");
  const podcast = data.podcastData || null;
  x.push("    <podcast>", `      <ativo>${podcast ? "1" : "0"}</ativo>`,
    `      <titulo_tarja>${esc(podcast?.tituloTarja || "")}</titulo_tarja>`,
    `      <subtitulo_tarja>${esc(podcast?.subtituloTarja || "")}</subtitulo_tarja>`,
    `      <introducao>${esc(podcast?.introducao || "")}</introducao>`, "      <perguntas>");
  (Array.isArray(podcast?.perguntas) ? podcast.perguntas : []).forEach((question, i) =>
    x.push(`        <pergunta ordem="${i + 1}">${esc(question)}</pergunta>`));
  x.push("      </perguntas>", `      <concluindo>${esc(podcast?.concluindo || "")}</concluindo>`, "      <imagens_apoio>");
  for (const url of Array.isArray(podcast?.apoioImagens) ? podcast.apoioImagens : []) x.push(`        <imagem>${esc(image(url))}</imagem>`);
  x.push("      </imagens_apoio>", "      <videos_apoio>");
  for (const url of Array.isArray(podcast?.apoioVideos) ? podcast.apoioVideos : []) x.push(`        <video>${esc(url)}</video>`);
  x.push("      </videos_apoio>", "    </podcast>", "  </roteiro>", "  <interatividade>");
  if (battle) {
    const side = (n, tag) => [`      <${tag}>`, `        <nome>${esc(battle[`artista${n}_musica`] || "")}</nome>`,
      `        <artista>${esc(battle[`artista${n}_nome`] || "")}</artista>`, "        <votos>0</votos>",
      `        <porcentagem>${esc(battle[`artista${n}_porcentagem`] ?? 50)}%</porcentagem>`,
      `        <capa_url>${esc(image(battle[`artista${n}_imagem`] || ""))}</capa_url>`, `      </${tag}>`];
    x.push('    <batalha ativa="1">', "      <titulo>Batalha Musical</titulo>", ...side(1, "musica_a"), ...side(2, "musica_b"));
    for (const n of [1, 2]) {
      x.push(`      <artista${n}_nome>${esc(battle[`artista${n}_nome`] || "")}</artista${n}_nome>`,
        `      <artista${n}_musica>${esc(battle[`artista${n}_musica`] || "")}</artista${n}_musica>`,
        `      <artista${n}_porcentagem>${esc(battle[`artista${n}_porcentagem`] ?? 50)}%</artista${n}_porcentagem>`,
        `      <artista${n}_imagem>${esc(image(battle[`artista${n}_imagem`] || ""))}</artista${n}_imagem>`);
    }
    x.push(`      <horario_inicio>${esc(battle.horario_inicio || "")}</horario_inicio>`,
      `      <horario_fim>${esc(battle.horario_fim || "")}</horario_fim>`, "    </batalha>");
  } else x.push('    <batalha ativa="0"></batalha>');
  if (poll) {
    x.push('    <enquete ativa="1">', `      <pergunta>${esc(poll.pergunta || "")}</pergunta>`,
      `      <opcao_a>${esc(poll.resposta1 || "Opção 1")}</opcao_a>`, "      <votos_a>0</votos_a>",
      `      <opcao_b>${esc(poll.resposta2 || "Opção 2")}</opcao_b>`, "      <votos_b>0</votos_b>");
    for (const n of [1, 2, 3, 4]) x.push(`      <resposta${n}>${esc(poll[`resposta${n}`] || "")}</resposta${n}>`);
    x.push(`      <resposta_correta>${esc(poll.resposta_correta || 1)}</resposta_correta>`,
      `      <horario_inicio>${esc(poll.horario_inicio || "")}</horario_inicio>`,
      `      <horario_fim>${esc(poll.horario_fim || "")}</horario_fim>`, "    </enquete>");
  } else x.push('    <enquete ativa="0"></enquete>');
  if (quiz) {
    x.push('    <quiz ativo="1">', `      <pergunta>${esc(quiz.pergunta || "")}</pergunta>`);
    ["a", "b", "c", "d"].forEach((letter, i) => x.push(`      <alternativa_${letter}>${esc(quiz[`resposta${i + 1}`] || "")}</alternativa_${letter}>`));
    for (const n of [1, 2, 3, 4]) x.push(`      <resposta${n}>${esc(quiz[`resposta${n}`] || "")}</resposta${n}>`);
    x.push(`      <resposta_correta>${esc(quiz.resposta_correta || 1)}</resposta_correta>`,
      `      <resposta_correta_texto>${esc(correctText(quiz) || "")}</resposta_correta_texto>`,
      `      <horario_inicio>${esc(quiz.horario_inicio || "")}</horario_inicio>`,
      `      <horario_fim>${esc(quiz.horario_fim || "")}</horario_fim>`,
      `      <explicacao>${esc(quiz.explicacao || "")}</explicacao>`,
      `      <imagem_resposta>${esc(image(quiz.imagem_resposta || ""))}</imagem_resposta>`, "    </quiz>");
  } else x.push('    <quiz ativo="0"></quiz>');
  x.push("  </interatividade>", "  <ticker>");
  if (news.length) {
    x.push("    <noticias>");
    news.forEach((item, i) => x.push(`      <noticia numero="${i + 1}">`, `        <titulo>${esc(item.titulo || "")}</titulo>`,
      `        <descricao>${esc(item.descricao || "")}</descricao>`, `        <url>${esc(item.url || "")}</url>`,
      `        <criada_em>${esc(item.criada_em || "")}</criada_em>`, "      </noticia>"));
    x.push("    </noticias>");
  }
  x.push("  </ticker>", "  <patrocinadores>", "    <programa_no_ar>", `      <programa_nome>${esc(onAir?.nome || "")}</programa_nome>`,
    sponsorXml(sponsor?.nome, sponsor?.logo_url ? image(sponsor.logo_url).split(/[?#]/)[0] : "", "      "),
    "    </programa_no_ar>", "  </patrocinadores>", "</geral>");
  return flattenGeralXml(x.join("\n"));
}

/**
 * A local activity opened in the HMD (housemix_interaction_activities) is
 * projected to the cloud row shape. `votes` are the totals per choice.
 */
export function projectLiveActivity(activity, votes = [], now = new Date(), timezone = undefined) {
  if (!activity || activity.state !== "open") return null;
  const from = activity.scheduled_from ? new Date(activity.scheduled_from) : null;
  const until = activity.scheduled_until ? new Date(activity.scheduled_until) : null;
  if (from && until && !(now >= from && now < until)) return null;
  const hhmm = date => date ? zonedClock(date, timezone).time : "";
  const choices = Array.isArray(activity.choices) ? activity.choices : [];
  const media = activity.media && typeof activity.media === "object" ? activity.media : {};
  const base = {id: activity.id, horario_inicio: hhmm(from), horario_fim: hhmm(until)};
  if (activity.kind === "battle") {
    const total = votes.reduce((sum, value) => sum + (Number(value) || 0), 0);
    const first = total ? Math.round(100 * (Number(votes[0]) || 0) / total) : 50;
    const split = value => {
      const text = String(value ?? ""), at = text.indexOf(" - ");
      return at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + 3)];
    };
    const [name1, song1] = split(choices[0]), [name2, song2] = split(choices[1]);
    return {...base, artista1_nome: name1, artista1_musica: song1, artista1_porcentagem: first, artista1_imagem: media.first || "",
      artista2_nome: name2, artista2_musica: song2, artista2_porcentagem: 100 - first, artista2_imagem: media.second || ""};
  }
  const answers = Object.fromEntries([1, 2, 3, 4].map(n => [`resposta${n}`, choices[n - 1] ?? ""]));
  if (activity.kind === "quiz") {
    return {...base, pergunta: activity.title, ...answers, resposta_correta: Number(activity.answer) + 1,
      explicacao: "", imagem_resposta: media.answer || ""};
  }
  return {...base, pergunta: activity.title, ...answers, resposta_correta: 1};
}

export const vmixXmlFeeds = Object.freeze({
  enquete: {filename: "enquete.xml", root: "items"},
  batalha: {filename: "batalha.xml", root: "items"},
  quiz: {filename: "quiz.xml", root: "items"},
  "tclock-shows": {filename: "tclock-shows.xml", root: "items"},
  "vmix-live": {filename: "vmix-live.xml", root: "vmix_live"},
  geral: {filename: "geral.xml", root: "geral"},
});
