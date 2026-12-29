// Formato MediaTouch, usado pela Cultura FM. Reconhecido pela estrutura do arquivo, e não pela conta:
// o código da rádio mudou no banco local e a música deixava de ser lida. O arquivo local vem no formato MediaTouch (PlayList com múltiplas Entry).
// A música tocando é sempre a entry com Event="00", cujos campos Title e
// Artist trazem, respectivamente, o nome da música e o nome do artista.
// Aceitamos aspas simples ou duplas, e também a variante onde Title/Artist
// são elementos filhos ao invés de atributos.

import { normalizeMusicText } from "@/lib/textEncoding";

export const CULTURA_FM_USER_ID = "b67436c6-ede1-4438-881d-18b9e923adda";

function decodeIso88591IfNeeded(raw: string): string {
  const encodingMatch = raw.match(/<\?xml[^>]+encoding=["']([^"']+)["']/i);
  const enc = (encodingMatch?.[1] || "").toLowerCase();
  if (!enc.includes("8859") && !enc.includes("1252")) return raw;
  try {
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i) & 0xff;
    return new TextDecoder("windows-1252").decode(bytes);
  } catch {
    return raw;
  }
}

export function isCulturaFmXmlPayload(_userId: string | null | undefined, text: string): boolean {
  const t = (text || "").trim();
  if (!t.startsWith("<")) return false;
  return /<PlayList\b/i.test(t) && /<Entry\b[^>]*Event\s*=/i.test(t);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (value: string) => value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, code: string) => {
  if (code[0] !== "#") return ENTITIES[code.toLowerCase()];
  const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : all;
});
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"], ENGLISH = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Dom Dez 27 22:01:25 2026" → "2026-12-27T22:01:25" (hora do computador da rádio). */
export function mediaTouchStart(value: string): string {
  const [, name, day, time, year] = /^\p{L}{3,}\.?\s+(\p{L}{3})\p{L}*\.?\s+(\d{1,2})\s+(\d{2}:\d{2}:\d{2})\s+(\d{4})$/u.exec(value.trim()) ?? [];
  const month = name ? Math.max(MONTHS.indexOf(name.toLowerCase()), ENGLISH.indexOf(name.toLowerCase())) : -1;
  return month < 0 ? "" : `${year}-${String(month + 1).padStart(2, "0")}-${day.padStart(2, "0")}T${time}`;
}

// Extrai um atributo (aspas simples ou duplas) de um trecho de atributos.
function grabAttr(attrChunk: string, name: string): string {
  const m = attrChunk.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  return unescape(m?.[1] ?? m?.[2] ?? "").trim();
}

// Extrai um elemento filho <Name>valor</Name> do corpo de uma entry.
function grabChild(body: string, name: string): string {
  const m = body.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return unescape(m?.[1] ?? "").trim();
}

export function parseCulturaFmXml(text: string): { artista: string; titulo: string; duracao: number; inicio: string } | null {
  const decoded = decodeIso88591IfNeeded(text || "");

  // Captura toda a Entry (com ou sem body). Grupo 1 = atributos, grupo 2 = body ou undefined.
  const entryRegex = /<Entry\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Entry\s*>)/gi;
  let match: RegExpExecArray | null;
  let winningAttrs = "";
  let winningBody = "";
  while ((match = entryRegex.exec(decoded)) !== null) {
    const attrs = match[1] || "";
    // Event pode vir como "00", "0", '00', etc.
    const event = grabAttr(attrs, "Event");
    if (/^0+$/.test(event)) {
      winningAttrs = attrs;
      winningBody = match[2] || "";
      break;
    }
  }
  if (!winningAttrs && !winningBody) return null;

  const titulo = normalizeMusicText(
    grabAttr(winningAttrs, "Title") || grabChild(winningBody, "Title")
  );
  const artista = normalizeMusicText(
    grabAttr(winningAttrs, "Artist") || grabChild(winningBody, "Artist")
  );
  const duracaoRaw =
    grabAttr(winningAttrs, "Duration") || grabChild(winningBody, "Duration");
  // Duration em ms (ex: 220775). Abaixo de 1000 só pode ser segundos.
  let duracao = 0;
  if (duracaoRaw) {
    const n = Number(duracaoRaw);
    if (Number.isFinite(n) && n > 0) duracao = n >= 1000 ? Math.round(n / 1000) : Math.round(n);
  }
  if (!titulo && !artista) return null;
  return { artista, titulo, duracao, inicio: mediaTouchStart(grabAttr(winningAttrs, "StartTime") || grabChild(winningBody, "StartTime")) };
}

export function culturaFmXmlToPseudoXml(text: string): string | null {
  const parsed = parseCulturaFmXml(text);
  if (!parsed) return null;
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<musica><interprete>${esc(parsed.artista || "Desconhecido")}</interprete><nome_musica>${esc(parsed.titulo || "Sem titulo")}</nome_musica><duracao>${parsed.duracao || 0}</duracao>${parsed.inicio ? `<horario>${parsed.inicio}</horario>` : ""}</musica>`;
}
