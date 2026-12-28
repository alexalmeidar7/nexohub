/** A registered word blocks whole words only: RAMP blocks "RAMP 01", never "TRAMPOLIM" (same rule as the station's server). */
const matchers = new Map<string, RegExp>();
export function blockedWordMatches(term: string, text: string): boolean {
  const word = term.normalize("NFC").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
  if (!word || !text) return false;
  let expression = matchers.get(word);
  if (!expression) {
    // No lookbehind: older TVs and browsers open this too.
    expression = new RegExp("(?:^|[^\\p{L}])" + word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "s?(?!\\p{L})", "u");
    matchers.set(word, expression);
  }
  return expression.test(text.normalize("NFC").toLocaleLowerCase("pt-BR").replace(/\s+/g, " "));
}
