const xmlCharacters = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const escape = value => String(value ?? "").toWellFormed().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, "")
  .replace(/[&<>"']/g, character => xmlCharacters[character]);

export function fmScriptXml(data, publishedAt, timezone = "America/Sao_Paulo") {
  if (!data || data.inactive || !data.text?.trim() || typeof data.studio !== "string") return null;
  const studio = data.studio.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (studio.includes("podcast") || !(studio.includes("fm") || studio.includes("estudio principal") || studio === "principal")) return null;

  const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  if (typeof data.airDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data.airDate) ||
      data.airDate > localDate.format(new Date(publishedAt))) return null;
  const fields = {
    programa: data.program,
    estudio: data.studio,
    data: data.airDate,
    atualizado_em: publishedAt,
    conteudo_html: data.text.split("\n").map(line => "<p>" + escape(line) + "</p>").join("\n"),
    roteiro_texto: data.text,
    horario: data.airTime,
    hora: data.airTime,
  };
  return '<?xml version="1.0" encoding="UTF-8"?>\n<programaExpress>\n' +
    Object.entries(fields).map(([tag, value]) => `  <${tag}>${escape(value)}</${tag}>`).join("\n") + "\n</programaExpress>";
}
