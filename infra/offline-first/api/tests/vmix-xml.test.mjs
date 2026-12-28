import assert from "node:assert/strict";
import {createRequire} from "node:module";
import test from "node:test";
import {
  projectLiveActivity, renderBatalhaXml, renderEnqueteXml, renderGeralXml, renderQuizXml, renderTclockShowsXml,
  renderVmixLiveXml, vmixImage, vmixXmlFeeds, weatherFields,
} from "../vmix-xml.mjs";

const require = createRequire(import.meta.url);
const {validReplicaXml} = require("../../../../desktop/xml-replica-policy.cjs");
const {feeds} = require("../../../../desktop/studio-feed-publisher.cjs");
const hash = "a".repeat(64), missing = "b".repeat(64);
const now = new Date("2026-12-21T17:30:20Z"); // Monday 14:30:20 in São Paulo

test("local media becomes a publisher reference only when the object exists", () => {
  assert.equal(vmixImage(`/__housemix_program_media/${hash}`, new Set([hash])), `/v1/programs/media/${hash}`);
  assert.equal(vmixImage(`/__housemix_program_media/${missing}`, new Set([hash])), "");
  assert.equal(vmixImage("https://cdn.invalid/a.png?x=1"), "https://cdn.invalid/a.png?x=1");
  // Without the cloud converter a non-PNG URL cannot reach the vMix.
  assert.equal(vmixImage("https://cdn.invalid/a.webp"), "https://cdn.invalid/a.webp");
  assert.equal(vmixImage("data:image/png;base64,AAAA"), "");
});

test("the item scheduled for now comes before an old activity left open without hours", () => {
  const poll = projectLiveActivity({id: "x", kind: "poll", state: "open", title: "Local?", choices: ["Sim", "Não"]}, [], now);
  const polls = [{pergunta: "Agendada", resposta1: "a", data_enquete: "2026-12-21", horario_inicio: "14:00", horario_fim: "15:00"}];
  assert.match(renderEnqueteXml({polls, live: poll}, now), /<pergunta>Agendada<\/pergunta>/);
  assert.match(renderEnqueteXml({polls, live: {...poll, horario_inicio: "14:00", horario_fim: "15:00"}}, now), /<pergunta>Local\?<\/pergunta>/);
  const xml = renderEnqueteXml({live: poll}, now);
  const night = [{artista1_nome: "Noite", data_batalha: "2026-12-20", horario_inicio: "23:00", horario_fim: "02:00"}];
  assert.match(renderBatalhaXml({battles: night}, new Date("2026-12-21T04:30:00Z")), /Noite/);
  assert.doesNotMatch(renderBatalhaXml({battles: [{...night[0], data_batalha: "2026-12-21"}]}, new Date("2026-12-21T04:30:00Z")), /Noite/);
  assert.match(xml, /<pergunta>Local\?<\/pergunta>/);
  assert.match(xml, /<resposta2>Não<\/resposta2>/);
  assert.equal(projectLiveActivity({kind: "poll", state: "draft", title: "x", choices: ["a", "b"]}, [], now), null);
  assert.equal(projectLiveActivity({kind: "poll", state: "closed", title: "x", choices: ["a", "b"]}, [], now), null);
  const scheduled = {kind: "quiz", state: "open", title: "Q", choices: ["a", "b", "c"], answer: 2,
    scheduled_from: "2026-12-21T17:00:00.000Z", scheduled_until: "2026-12-21T18:00:00.000Z", media: {answer: `/__housemix_program_media/${hash}`}};
  const quiz = projectLiveActivity(scheduled, [], now);
  assert.deepEqual([quiz.horario_inicio, quiz.horario_fim, quiz.resposta_correta], ["14:00", "15:00", 3]);
  assert.match(renderQuizXml({live: quiz, available: new Set([hash])}, now),
    new RegExp(`<resposta_correta_texto>c</resposta_correta_texto>[\\s\\S]*<imagem_resposta>/v1/programs/media/${hash}</imagem_resposta>`));
  assert.equal(projectLiveActivity(scheduled, [], new Date("2026-12-21T18:00:00Z")), null);
});

test("a local battle shows the share of local and listener votes", () => {
  const battle = projectLiveActivity({id: "b", kind: "battle", state: "open", title: "A / B",
    choices: ["Banda A - Canção A", "Banda B"], media: {first: `/__housemix_program_media/${hash}`}}, [3, 1], now);
  const xml = renderBatalhaXml({live: battle, stationName: "Rádio Local", available: new Set([hash])}, now);
  for (const fragment of ["<emissora>Rádio Local</emissora>", "<artista1_nome>Banda A</artista1_nome>",
    "<artista1_musica>Canção A</artista1_musica>", "<artista1_porcentagem>75%</artista1_porcentagem>",
    "<artista2_nome>Banda B</artista2_nome>", "<artista2_porcentagem>25%</artista2_porcentagem>",
    `<artista1_imagem>/v1/programs/media/${hash}</artista1_imagem>`]) assert.ok(xml.includes(fragment), fragment);
  assert.equal(projectLiveActivity({kind: "battle", state: "open", choices: ["A", "B"]}, [0, 0], now).artista1_porcentagem, 50);
});

test("tclock-shows takes the weather from the last local tempo.xml", () => {
  const tempo = "<previsao><cidade>Goiânia</cidade><temperatura>31°C</temperatura><descricao>Sol</descricao>" +
    "<url_imagem_icone>https://cdn.invalid/sol.png</url_imagem_icone></previsao>";
  const weather = weatherFields(tempo);
  assert.equal(weather.icone_url, "https://cdn.invalid/sol.png");
  const xml = renderTclockShowsXml({programs: [], weather, city: weather.cidade}, now);
  assert.match(xml, /<clima_temperatura>31°C<\/clima_temperatura>[\s\S]*<clima_cidade>Goiânia<\/clima_cidade>/);
  assert.equal(weatherFields("<previsao><disponivel>0</disponivel></previsao>"), null);
});

test("every new file passes the root check of the publisher and the LAN replica", () => {
  const empty = {
    enquete: renderEnqueteXml({}, now), batalha: renderBatalhaXml({}, now), quiz: renderQuizXml({}, now),
    "tclock-shows": renderTclockShowsXml({}, now), "vmix-live": renderVmixLiveXml({}, now), geral: renderGeralXml({}, now),
  };
  for (const [kind, xml] of Object.entries(empty)) {
    const feed = feeds.find(item => item.kind === kind);
    assert.equal(feed.filename, vmixXmlFeeds[kind].filename);
    assert.match(xml, new RegExp(`^<\\?xml[^?]*\\?>\\s*<${feed.root}>`), kind);
    assert.ok(xml.trimEnd().endsWith(`</${feed.root}>`), kind);
    if (["enquete", "batalha", "quiz", "tclock-shows"].includes(kind)) assert.ok(validReplicaXml(feed.filename, xml), kind);
  }
  assert.match(empty.geral, /<estacao_slug>default<\/estacao_slug>/);
  assert.match(empty.geral, /<musica_atual_titulo>Programação Musical<\/musica_atual_titulo>/);
});
