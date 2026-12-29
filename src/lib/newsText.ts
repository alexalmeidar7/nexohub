/** Headline, subtitle and the check of facts of a news item, without any AI. */
const plain = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const squeeze = (value: string) => value.replace(/\s+/g, " ").trim();
/** A file name or an error page is never a headline ("D13219.htm", "404"). */
export function badHeadline(value: string): boolean {
  const text = squeeze(value);
  return text.length < 8 || !/\p{L}{3}/u.test(text) || /^[\w.-]+\.(?:s?html?|php|aspx?|jsp|pdf)$/i.test(text) || !/\s/.test(text) && /\d|[-_]/.test(text) ||
    /^(?:404|403|500|acesso negado|access denied|just a moment|attention required|pagina nao encontrada|page not found|not found|erro|error|untitled|sem titulo|home|inicio|pagina inicial)\b/.test(plain(text));
}
/** Takes the name of the site out of the title: "Notícia - Portal X", "Portal X | Notícia". */
export function cleanHeadline(raw: string, site = "", address = ""): string {
  let host = ""; try { host = new URL(address).hostname.replace(/^www\./, "").split(".")[0]; } catch { /* no address */ }
  const parts = squeeze(raw).split(/\s+[|•·›»]+\s+|\s+[-–—]\s+/), marks = squeeze(raw).match(/\s+[|•·›»]+\s+|\s+[-–—]\s+/g) ?? [];
  const known = [site, host].map(plain).map(value => value.replace(/ /g, "")).filter(value => value.length > 2);
  const isSite = (value: string) => { const text = plain(value).replace(/ /g, ""); return Boolean(text) && known.some(name => text === name || text.length < 40 && (text.includes(name) || name.includes(text) && text.length > 3)); };
  while (parts.length > 1) {
    const last = parts[parts.length - 1], mark = marks[marks.length - 1] ?? "", words = last.split(" ").length;
    // A short piece after a bar is a section or the site; after a dash only when it is the site itself.
    if (isSite(last) || /[|•·›»]/.test(mark) && words <= 4 && parts.slice(0, -1).some(part => part.length >= last.length)) { parts.pop(); marks.pop(); } else break;
  }
  while (parts.length > 1 && (isSite(parts[0]) || /[|•·›»]/.test(marks[0] ?? "") && parts[0].split(" ").length <= 2)) { parts.shift(); marks.shift(); }
  return parts.reduce((text, part, index) => text + (index ? marks[index - 1] : "") + part, "").replace(/\s*\.$/, "").trim();
}
/** Pages of the government put the name of the office in the title: the headline comes from the law itself. */
export function headlineFrom(title: string, text: string): string {
  const law = /^\s*(decreto(?:-lei)?|lei(?: complementar)?|medida provis[óo]ria|portaria|resolu[çc][ãa]o|instru[çc][ãa]o normativa)[^\n]{0,24}?n[ºo°.]+\s*([\d.]+(?:[/-]\d+)?)/im.exec(text.slice(0, 1200));
  const office = badHeadline(title) || /^(?:presid[êe]ncia|minist[ée]rio|governo|prefeitura|c[âa]mara|senado|secretaria|portal|casa civil|di[áa]rio oficial|tribunal|assembleia)\b(?:\s+(?:d[aeo]s?|e|do estado|municipal|federal|\p{Lu}[\p{L}.-]*))*$/u.test(title.trim().replace(/^\p{Lu}/u, letter => letter.toLocaleLowerCase("pt-BR")));
  if (law && (office || plain(title).length < 45 && /\d/.test(title))) {
    const kind = law[1].toLocaleLowerCase("pt-BR"), name = kind.charAt(0).toLocaleUpperCase("pt-BR") + kind.slice(1) + " nº " + law[2].replace(/\.$/, "");
    const about = text.slice(law.index + law[0].length, 3000).split(/\n+/).map(squeeze).find(line => /^(?:disp[õo]e|altera|institui|regulamenta|estabelece|cria|define|fixa|autoriza|aprova|revoga|pro[íi]be|abre)\b/i.test(line));
    if (!about) return name;
    const subject = /^disp[õo]e sobre (?:[oa]s?\s+)?(.+)$/i.exec(about)?.[1];
    return (subject ? `${name}: ${subject}` : `${name} ${about.charAt(0).toLocaleLowerCase("pt-BR")}${about.slice(1)}`).replace(/\.$/, "").replace(/ a vigorar a partir de/, " a partir de");
  }
  if (!office) return title;
  const line = text.split(/\n+/).map(squeeze).find(value => value.length >= 20 && value.length <= 160 && !badHeadline(value));
  return line ?? (badHeadline(title) ? "" : title);
}
const LOOSE = /\s+(?:de|da|do|das|dos|e|a|o|as|os|em|no|na|nos|nas|que|para|por|pelo|pela|com|ao|aos|à|às|um|uma|se|ou|mas|sobre|entre|até|após|como|quando|seu|sua)$/i;
/** Shortens at the end of an idea; only without one it cuts between words. */
export function fitHeadline(raw: string, limit: number): string {
  const text = squeeze(raw);
  if (text.length <= limit) return text;
  // Strong ends first; a comma only when most of the space is already used.
  for (const [mark, least] of [[/[.;:!?](?=\s)|\s[-–—](?=\s)/g, .5], [/,(?=\s)/g, .65]] as const) {
    const ends = [...text.slice(0, limit + 1).matchAll(mark)].map(match => match.index).filter(index => index >= limit * least);
    if (ends.length) return text.slice(0, ends[ends.length - 1]).trim();
  }
  let cut = text.slice(0, limit - 1); const space = cut.lastIndexOf(" "); if (space > 0) cut = cut.slice(0, space);
  while (LOOSE.test(cut)) cut = cut.replace(LOOSE, "");
  return cut.replace(/[.,;:!?\s]+$/, "") + "…";
}
/** Another information of the news, never the headline again. */
export function newsSubtitle(title: string, summary: string, text: string, limit: number): string {
  const main = new Set(plain(title).split(" ").filter(word => word.length > 3));
  const repeats = (value: string) => { const words = plain(value).split(" ").filter(word => word.length > 3); return !words.length || words.filter(word => main.has(word)).length / Math.min(words.length, Math.max(1, main.size)) > .7; };
  const sentences = [summary, ...text.split(/\n+/).slice(0, 5)].flatMap(part => squeeze(part).match(/(?:[^.!?]|[.](?=\d|\w))+(?:[.!?]+|$)/g) ?? []).map(squeeze).filter(value => value.length >= 25);
  const found = sentences.find(value => value.length <= limit && !repeats(value)) ?? sentences.find(value => !repeats(value));
  return found ? fitHeadline(found, limit).replace(/\.$/, "") : "";
}
/** Numbers and names of the suggestion that are not in the news. Empty = everything was found. */
export function missingFacts(suggestion: string, source: string): string[] {
  const digits = (value: string) => value.replace(/[.\s](?=\d{3}\b)/g, "").replace(/,00\b/g, "").replace(/^0+(?=\d)/, "");
  const numbers = new Set((source.match(/\d[\d.,]*/g) ?? []).map(value => digits(value.replace(/[.,]+$/, "")))), words = new Set(plain(source).split(" "));
  const wrong = (suggestion.match(/\d[\d.,]*/g) ?? []).map(value => value.replace(/[.,]+$/, "")).filter(value => !numbers.has(digits(value)));
  // Capitals in the middle of a sentence are names; the first word of each part is not checked.
  for (const part of suggestion.split(/[.:!?]\s+|\n/)) for (const word of part.trim().split(/\s+/).slice(1)) {
    const name = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (name.length > 2 && /^\p{Lu}/u.test(name) && !words.has(plain(name)) && !plain(name).split(" ").every(item => words.has(item))) wrong.push(name);
  }
  return [...new Set(wrong)];
}
/** Calls of the site in the middle of the article, which are not to be read on air. */
export function cleanArticle(raw: string): string {
  const call = /^(?:continua(?:r lendo)?(?: depois| ap[óo]s)?(?: d?a)? (?:publicidade|an[úu]ncio)|publicidade|an[úu]ncio|propaganda|leia (?:tamb[ée]m|mais)\b.*|veja (?:tamb[ée]m|mais)\b.*|saiba mais\b.*|assista(?: ao v[íi]deo)?\b.{0,60}|confira (?:tamb[ée]m)\b.*|(?:inscreva-se|assine|cadastre-se|siga|participe|receba|clique aqui|entre no (?:grupo|canal))\b.*(?:gratuit|newsletter|whatsapp|telegram|instagram|e-?mail|canal|grupo|not[íi]cias|manchete|google|assinante).*|(?:compartilhe|comente|coment[áa]rios)\b.{0,60}|\(?(?:reportagem|texto|edi[çc][ãa]o)\s*(?:adicional )?(?:de|por)\s*:?[^.]{0,160}\)?)[.:!]?$/i;
  return raw.split(/\n/).filter(line => !call.test(squeeze(line))).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
