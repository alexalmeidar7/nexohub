"use strict";

const roots = Object.freeze({
  "tempo.xml": "previsao",
  "roteiro.xml": "programaExpress",
  "musica.xml": "items",
  "enquete.xml": "items",
  "batalha.xml": "items",
  "quiz.xml": "items",
  "cenarios-estudio.xml": "cenarios_estudio",
  "tclock-shows.xml": "items",
});
const markers = Object.freeze({
  "musica.xml": /<dados\b[\s\S]*<musica_atual>[\s\S]*<artista_atual>[\s\S]*<info_music>/,
  "enquete.xml": /<enquete\b/,
  "batalha.xml": /<batalha\b/,
  "quiz.xml": /<dados\b[\s\S]*<pergunta\b/,
  "tclock-shows.xml": /<dados\b[\s\S]*<clima_cidade\b/,
});

function snapshotMaxAge(filename) {
  if (filename === "musica.xml") return 3_000;
  return filename === "tempo.xml" ? 90_000 : 10_000;
}

function validReplicaXml(filename, xml) {
  if (!Object.hasOwn(roots, filename) || typeof xml !== "string" || Buffer.byteLength(xml) > 25_000) return false;
  const root = roots[filename];
  const content = xml.trim().replace(/^<\?xml\s[^?]*\?>\s*/i, "");
  if (filename === "musica.xml" && /<(?:empresa_logo|programa_nome|locutor_nome)\b/.test(content)) return false;
  return new RegExp(`^<${root}(?:\\s[^>]*)?>[\\s\\S]*<\\/${root}>$`).test(content) &&
    (!Object.hasOwn(markers, filename) || markers[filename].test(content)) &&
    !/<(?:\?|!DOCTYPE\b|!ENTITY\b|erro(?:r)?\b|parsererror\b)|\b(?:file|housemix-local):\/\/|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/i.test(content);
}

module.exports = { roots, snapshotMaxAge, validReplicaXml };
