// One key for every way of writing the same song: case, accents, punctuation, "feat." and the order of the artists.
// The artist is always part of the key ("Numb" of two artists are two songs). Same rule as hostinger/nexo-master/nome.php.
const plain = value => String(value ?? "").toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "");
const clean = value => value.replace(/['’`´]/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const version = "(?:ao vivo|live|acustic[oa]|acoustic|remix|radio edit|edit|version|versao|remaster(?:ed|izado)?|deluxe|bonus|feat|ft|part|participacao|com )";
const inside = new RegExp(`[\\(\\[][^\\)\\]]*\\b${version}[^\\)\\]]*[\\)\\]]`, "gu"), after = new RegExp(`\\s[-–—]\\s[^-–—]*\\b${version}.*$`, "u");
export function titleKey(value) {
  return clean(plain(value).replace(inside, " ").replace(after, " ").replace(/\s(?:feat|ft|part)\b\.?\s.*$/u, " "));
}
export function artistKey(value) {
  return [...new Set(plain(value).split(/\s*(?:[/,;&+|]|\b(?:feat|ft|part|participacao)\b\.?|\s(?:e|and|x|com|with|vs)\s)\s*/u).map(clean).filter(Boolean))].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).join("+");
}
// Another recording of the same song keeps its own key ("~vivo"), and uses the original's text unless it has its own.
function variant(value) {
  const text = plain(value);
  if (!/[([]|\s[-–—]\s/u.test(text)) return "";
  const rest = text.replace(/^[^([]*?(?=[([]|\s[-–—]\s)/u, "");
  if (/\b(?:ao vivo|live)\b/u.test(rest)) return "~vivo";
  if (/\b(?:acustic[oa]|acoustic)\b/u.test(rest)) return "~acustico";
  return /\bremix\b/u.test(rest) ? "~remix" : "";
}
export function matchKey(artist, title) {
  const a = artistKey(artist), t = titleKey(title);
  if (!a) return "";
  if (t) return a + "|" + t + variant(title);
  const whole = clean(plain(title));
  return whole ? a + "|" + whole : "";
}
export const baseKey = key => key.split("~", 1)[0];
