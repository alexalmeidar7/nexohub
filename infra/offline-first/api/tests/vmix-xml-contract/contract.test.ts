// Contract: for the same rows, each local renderer produces the same XML as
// the Edge Function the vMix reads today. The Edge code runs unchanged in
// Deno against an in-memory Supabase client; network access is replaced by a
// stub that answers 404, so nothing leaves this machine.
//   deno test --no-config --import-map=infra/offline-first/api/tests/vmix-xml-contract/import_map.json \
//     --allow-read --allow-env infra/offline-first/api/tests/vmix-xml-contract/contract.test.ts
import {fixture} from "./fake-supabase.ts";
import * as local from "../../vmix-xml.mjs";

type Render = (state: Record<string, unknown>, now: Date) => string;
const {renderBatalhaXml, renderEnqueteXml, renderGeralXml, renderQuizXml, renderTclockShowsXml, renderVmixLiveXml} =
  local as unknown as Record<string, Render>;

function assertEquals(actual: unknown, expected: unknown, label = "") {
  if (actual === expected) return;
  const a = String(actual).split("\n"), b = String(expected).split("\n");
  const line = a.findIndex((value, i) => value !== b[i]);
  throw new Error(`${label} differs at line ${line + 1}:\n  local: ${a[line]}\n  edge:  ${b[line]}`);
}

const OWNER = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const png = (name: string) => `https://cdn.invalid/${name}.png`;

Deno.env.set("SUPABASE_URL", "https://supabase.invalid");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "contract-test-only");
const requested: string[] = [];
globalThis.fetch = (input: RequestInfo | URL) => {
  requested.push(String(input instanceof Request ? input.url : input));
  return Promise.resolve(new Response("", {status: 404}));
};
console.log = () => {};

const handlers: Record<string, (req: Request) => Promise<Response>> = {};
let loading = "";
Object.defineProperty(Deno, "serve", {
  configurable: true, writable: true,
  value: (handler: (req: Request) => Promise<Response>) => { handlers[loading] = handler; return {}; },
});
for (const name of ["enquete", "batalha", "quiz", "tclock-shows", "vmix-live", "geral"]) {
  loading = name;
  await import(`../../../../../supabase/functions/serve-xml-${name}/index.ts`);
}

const RealDate = Date;
async function edge(name: string, query: string, at: Date) {
  const fixed = at.getTime();
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [string])); else super(fixed);
    }
    static override now() { return fixed; }
  }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    const response = await handlers[name](new Request(`https://edge.invalid/serve-xml-${name}?${query}`));
    assertEquals(response.status, 200, name);
    return await response.text();
  } finally { globalThis.Date = RealDate; }
}

const tempo = `<?xml version="1.0" encoding="UTF-8"?><previsao><disponivel>1</disponivel><cidade>Goiânia</cidade>
<temperatura>31°C</temperatura><descricao>Sol &amp; nuvens</descricao><minima>21°</minima><maxima>33°</maxima>
<umidade>40%</umidade><vento>12 km/h</vento><icone_url>${png("sol")}</icone_url></previsao>`;
const script = {
  participantes: [{nome: "Ana", cargo: "Convidada", instagram: "@ana"}],
  escaladaList: ["Abertura", {titulo: "Destaque", imagemUrl: png("destaque")}],
  blocos: [{noticias: [{titulo: "Notícia 1", subtitulo: "Sub", imagemUrl: png("n1"), escalada: true}, {titulo: "Notícia 2"}]}],
  podcastData: {tituloTarja: "Tarja", perguntas: ["P1", "P2"], apoioImagens: [png("apoio")], apoioVideos: ["https://v.invalid/1"]},
};

function load(day: string, yesterday: string, now: Date) {
  const programs = [
    {id: "p-1", user_id: OWNER, nome: "Manhã & Cia", descricao: "Bom dia", estudio: "Estúdio FM", horario_inicio: "06:00:00",
      horario_fim: "12:00:00", dias_semana: ["Segunda", "Terça"], ativo: true, capa: png("capa1"), thumb: png("thumb1"),
      selo: png("selo1"), apresentador_id: "a-1", apresentadores_ids: ["a-1"], classificacao_etaria: "Livre"},
    {id: "p-2", user_id: OWNER, nome: "Tarde <ao vivo>", descricao: "", estudio: "Estúdio FM", horario_inicio: "12:00:00",
      horario_fim: "18:00:00", dias_semana: ["Segunda"], ativo: true, capa: "", thumb: png("thumb2"), selo: "",
      apresentador_id: null, apresentadores_ids: ["a-2"], classificacao_etaria: "12 anos"},
    {id: "p-3", user_id: OWNER, nome: "Madrugada", descricao: "Noite adentro", estudio: "FM", horario_inicio: "23:00:00",
      horario_fim: "02:00:00", dias_semana: ["Segunda"], ativo: true, capa: png("capa3"), thumb: "", selo: png("selo3"),
      apresentador_id: "a-1", apresentadores_ids: [], classificacao_etaria: null},
    {id: "p-4", user_id: OWNER, nome: "Inativo", estudio: "FM", horario_inicio: "00:00:00", horario_fim: "23:59:00",
      dias_semana: ["Segunda", "Terça"], ativo: false},
    {id: "p-5", user_id: OTHER, nome: "Outra emissora", estudio: "FM", horario_inicio: "00:00:00", horario_fim: "23:59:00",
      dias_semana: ["Segunda", "Terça"], ativo: true},
  ];
  const presenters = [
    {id: "a-1", user_id: OWNER, nome: "Locutor 1", instagram: "@l1", foto: png("l1"), ativo: true},
    {id: "a-2", user_id: OWNER, nome: "Locutora 2", instagram: "", foto: png("l2"), ativo: true},
  ];
  const logos = [
    {id: "s-1", user_id: OWNER, nome: "Patrocínio A", logo_url: png("sa"), programa_id: "p-2", data_final: "2099-01-01",
      created_at: "2026-01-01T00:00:00Z", ativo: true, excluido: false},
    {id: "s-2", user_id: OWNER, nome: "Patrocínio B", logo_url: png("sb"), programa_id: "p-2", data_final: "2099-01-01",
      created_at: "2026-01-02T00:00:00Z", ativo: true, excluido: false},
    {id: "s-3", user_id: OWNER, nome: "Vencido", logo_url: png("sc"), programa_id: "p-2", data_final: "2020-01-01",
      created_at: "2026-01-03T00:00:00Z", ativo: true, excluido: false},
    {id: "s-4", user_id: OWNER, nome: "Madrugada", logo_url: png("sd"), programa_id: "p-3", data_final: "2099-01-01",
      created_at: "2026-01-04T00:00:00Z", ativo: true, excluido: false},
  ];
  const polls = [
    {id: "e-1", user_id: OWNER, pergunta: "Qual é o melhor? 'A' & \"B\"", resposta1: "A", resposta2: "B", resposta3: "", resposta4: null,
      resposta_correta: 2, data_enquete: day, horario_inicio: "14:00", horario_fim: "15:00"},
    {id: "e-2", user_id: OWNER, pergunta: "Manhã", resposta1: "Sim", resposta2: "Não", resposta_correta: 1,
      data_enquete: day, horario_inicio: "08:00", horario_fim: "09:00"},
    {id: "e-3", user_id: OWNER, pergunta: "Virada", resposta1: "1", resposta2: "2", resposta_correta: null,
      data_enquete: yesterday, horario_inicio: "23:30", horario_fim: "01:00"},
    {id: "e-4", user_id: OTHER, pergunta: "Outra", resposta1: "x", resposta2: "y", data_enquete: day,
      horario_inicio: "00:00", horario_fim: "23:59"},
  ];
  const battles = [
    {id: "b-1", user_id: OWNER, artista1_nome: "Banda A", artista1_musica: "Canção A", artista1_porcentagem: 62,
      artista1_imagem: png("ba"), artista2_nome: "Banda B", artista2_musica: "Canção B", artista2_porcentagem: null,
      artista2_imagem: "https://cdn.invalid/bb.webp", data_batalha: day, horario_inicio: "14:15", horario_fim: "14:45"},
    {id: "b-2", user_id: OWNER, artista1_nome: "Cedo", artista2_nome: "Cedo 2", artista1_porcentagem: 50,
      artista2_porcentagem: 50, data_batalha: day, horario_inicio: "07:00", horario_fim: "08:00"},
  ];
  const quizzes = [
    {id: "q-1", user_id: OWNER, pergunta: "Capital?", resposta1: "Goiânia", resposta2: "Anápolis", resposta3: "Rio Verde",
      resposta4: "", resposta_correta: 1, data_quiz: day, horario_inicio: "14:00", horario_fim: "16:00",
      explicacao: "É a capital", imagem_resposta: png("quiz"), created_at: "2026-12-01T10:00:00Z"},
    {id: "q-2", user_id: OWNER, pergunta: "Mais novo", resposta1: "x", resposta2: "y", resposta_correta: 3,
      data_quiz: day, horario_inicio: "13:00", horario_fim: "15:00", explicacao: null, imagem_resposta: "",
      created_at: "2026-12-02T10:00:00Z"},
  ];
  const roteiros = [{id: "r-1", user_id: OWNER, programa_nome: "Tarde <ao vivo>", estudio: "Estúdio FM", data_programa: day,
    horario: "12:00", subtitulo: "Especial", participantes: JSON.stringify(JSON.stringify(script)), xml_pushed_at: "2026-12-20T10:00:00Z",
    created_at: "2026-12-20T09:00:00Z", updated_at: "2026-12-20T09:30:00Z"}];
  const music = {music_current_title: "Música & Letra", music_current_artist: "Artista", music_current_cover: png("cover"),
    music_current_curiosity: "Curiosidade da faixa"};
  fixture.tables = {
    programas: programs, apresentadores: presenters, logos_patrocinadores: logos, enquetes_agendadas: polls,
    batalhas_agendadas: battles, quiz_agendados: quizzes, roteiros, noticias: [], sub_users: [], curiosidades_musicais: [],
    empresa_config: [{user_id: OWNER, nome: "Rádio Contrato", logo: png("logo"), timezone: "America/Sao_Paulo"}],
    profiles: [{user_id: OWNER, cidade: "Goiânia", estado: "GO"}],
    user_settings: [{user_id: OWNER, weather_city: "Goiânia", weather_lat: null, weather_lon: null,
      dashboard_items: music, updated_at: new RealDate(now.getTime() - 60000).toISOString()}],
    musicas_tocadas: [],
  };
  fixture.files = {[`xml-files/xml-tempo-${OWNER}.xml`]: tempo};
  const own = <T extends {user_id?: string}>(rows: T[]) => rows.filter(row => row.user_id === OWNER);
  return {programs: own(programs), presenters, logos, polls: own(polls), battles, quizzes, roteiros, music};
}

const moments = {
  "segunda 14:30:20": new RealDate("2026-12-21T17:30:20Z"),
  "segunda 12:00:05": new RealDate("2026-12-21T15:00:05Z"),
  "terça 00:30:00": new RealDate("2026-12-22T03:30:00Z"),
  "terça 05:00:00": new RealDate("2026-12-22T08:00:00Z"),
};

for (const [label, now] of Object.entries(moments)) {
  const day = new Intl.DateTimeFormat("en-CA", {timeZone: "America/Sao_Paulo"}).format(now);
  const yesterday = new RealDate(RealDate.parse(day + "T12:00:00Z") - 86400000).toISOString().slice(0, 10);
  const query = `user_id=${OWNER}&slug=contrato`;

  Deno.test(`enquete.xml — ${label}`, async () => {
    const data = load(day, yesterday, now);
    assertEquals(renderEnqueteXml({polls: data.polls}, now), await edge("enquete", query, now));
  });
  Deno.test(`batalha.xml — ${label}`, async () => {
    const data = load(day, yesterday, now);
    assertEquals(renderBatalhaXml({battles: data.battles}, now), await edge("batalha", query, now));
  });
  Deno.test(`quiz.xml — ${label}`, async () => {
    const data = load(day, yesterday, now);
    assertEquals(renderQuizXml({quizzes: data.quizzes}, now), await edge("quiz", query, now));
  });
  Deno.test(`tclock-shows.xml — ${label}`, async () => {
    const data = load(day, yesterday, now);
    assertEquals(renderTclockShowsXml({programs: data.programs, city: "Goiânia"}, now), await edge("tclock-shows", query, now));
  });
  Deno.test(`vmix-live.xml — ${label}`, async () => {
    const data = load(day, yesterday, now);
    const music = {titulo: data.music.music_current_title, artista: data.music.music_current_artist, capa: data.music.music_current_cover};
    assertEquals(renderVmixLiveXml({programs: data.programs, presenters: data.presenters, logos: data.logos, music}, now),
      await edge("vmix-live", `uid=${OWNER}`, now));
  });
  Deno.test(`geral.xml — ${label}`, async () => {
    const data = load(day, yesterday, now);
    const local = renderGeralXml({
      slug: "contrato", stationName: "Rádio Contrato", stationLogo: png("logo"), timezone: "America/Sao_Paulo",
      programs: data.programs, presenters: data.presenters, logos: data.logos, polls: data.polls, battles: data.battles,
      quizzes: data.quizzes, scripts: data.roteiros, weatherXml: tempo, city: "Goiânia", news: [],
      music: {musica: data.music.music_current_title, artista: data.music.music_current_artist, capa: data.music.music_current_cover},
      curiosity: data.music.music_current_curiosity,
    }, now);
    assertEquals(local, await edge("geral", query, now));
  });
}

Deno.test("only third-party lookups were attempted, and the stub refused them", () => {
  // fetch is replaced above, so nothing leaves this machine. The Edge Functions only tried the
  // lookups the local files never make: geocoding, music artwork and the wsrv.nl PNG converter.
  for (const url of requested) {
    if (!/^https:\/\/(geocoding-api\.open-meteo\.com|api\.deezer\.com|itunes\.apple\.com|wsrv\.nl)\//.test(url)) throw new Error("unexpected request " + url);
  }
});

Deno.test("the fixtures select real content, so equal output is not two empty files", async () => {
  const now = moments["segunda 14:30:20"];
  load("2026-12-21", "2026-12-20", now);
  const expected: Record<string, string[]> = {
    enquete: ["Qual é o melhor? &apos;A&apos; &amp; &quot;B&quot;"],
    batalha: ["Banda A", "62%", png("ba")],
    quiz: ["Mais novo", "<resposta_correta>3</resposta_correta>"],
    geral: ["Tarde &lt;ao vivo&gt;", "<roteiro_ativo>1</roteiro_ativo>", "Notícia 1", "Capital?", "Patrocínio", "31°C"],
  };
  for (const [name, fragments] of Object.entries(expected)) {
    const xml = await edge(name, `user_id=${OWNER}&slug=contrato`, now);
    for (const fragment of fragments) if (!xml.includes(fragment)) throw new Error(`${name} lacks ${fragment}`);
  }
  const live = await edge("vmix-live", `uid=${OWNER}`, now);
  for (const fragment of ["<nome>Tarde &lt;ao vivo&gt;</nome>", "Locutora 2", "Música &amp; Letra"]) {
    if (!live.includes(fragment)) throw new Error(`vmix-live lacks ${fragment}`);
  }
  // Like the cloud, vmix-live rotates every sponsor of the program, expired ones included.
  if (!/<patrocinador>\s*<nome>[^<]+<\/nome>\s*<url>https:/.test(live)) throw new Error("vmix-live lacks the sponsor");
  const night = await edge("vmix-live", `uid=${OWNER}`, moments["terça 00:30:00"]);
  if (!night.includes("<nome>Madrugada</nome>")) throw new Error("vmix-live misses the program that crosses midnight");
});
