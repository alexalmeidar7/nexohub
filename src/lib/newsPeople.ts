/** Who, or what, the photo of a news item must show: the person of the headline first, then the place or the subject. */
const plain = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Short names used by the press and the name the free photos are filed under.
const KNOWN: [string, string][] = [["lula", "Luiz Inácio Lula da Silva"], ["bolsonaro", "Jair Bolsonaro"], ["flavio bolsonaro", "Flávio Bolsonaro"], ["eduardo bolsonaro", "Eduardo Bolsonaro"], ["michelle bolsonaro", "Michelle Bolsonaro"],
  ["janja", "Janja Lula da Silva"], ["alckmin", "Geraldo Alckmin"], ["haddad", "Fernando Haddad"], ["moraes", "Alexandre de Moraes"], ["dino", "Flávio Dino"], ["barroso", "Luís Roberto Barroso"], ["fachin", "Edson Fachin"], ["gilmar mendes", "Gilmar Mendes"],
  ["tarcisio", "Tarcísio de Freitas"], ["caiado", "Ronaldo Caiado"], ["zema", "Romeu Zema"], ["marconi", "Marconi Perillo"], ["daniel vilela", "Daniel Vilela"], ["mabel", "Sandro Mabel"], ["motta", "Hugo Motta"], ["alcolumbre", "Davi Alcolumbre"], ["galipolo", "Gabriel Galípolo"],
  ["dilma", "Dilma Rousseff"], ["temer", "Michel Temer"], ["marina silva", "Marina Silva"], ["tebet", "Simone Tebet"], ["trump", "Donald Trump"], ["biden", "Joe Biden"], ["kamala", "Kamala Harris"], ["putin", "Vladimir Putin"], ["zelensky", "Volodymyr Zelenskyy"],
  ["netanyahu", "Benjamin Netanyahu"], ["macron", "Emmanuel Macron"], ["milei", "Javier Milei"], ["maduro", "Nicolás Maduro"], ["xi jinping", "Xi Jinping"], ["papa leao", "Pope Leo XIV"], ["musk", "Elon Musk"], ["neymar", "Neymar"], ["ancelotti", "Carlo Ancelotti"], ["vinicius junior", "Vinícius Júnior"], ["vini jr", "Vinícius Júnior"]];
const NOT_PEOPLE = /^(?:brasil|brasilia|goias|goiania|eua|estados unidos|cuba|china|russia|ucrania|israel|venezuela|argentina|sao paulo|rio de janeiro|minas gerais|stf|stj|tse|pf|prf|pm|inss|sus|pib|mec|enem|senado|camara|congresso|governo|ministerio|prefeitura|justica|policia|tribunal|uniao|receita|banco central|petrobras|anvisa|natal|ano novo|copa|deus)\b/;
const LINK = "(?:\\s+(?:d[aeo]s?|e|von|van)\\s+|\\s+)";
/** Names written with capitals, whole ("Gabriel Galípolo", "Paulo de Tarso"). */
function names(title: string, text: string): string[] {
  const found = [...title.matchAll(new RegExp(`\\p{Lu}[\\p{L}'’-]+(?:${LINK}\\p{Lu}[\\p{L}'’-]+)*`, "gu"))].map(match => ({ name: match[0], first: !title.slice(0, match.index).trim() }));
  return found.flatMap(({ name, first }) => {
    // The first word always has a capital: it is a name only when the article writes it so in the middle of a sentence.
    if (!first || new RegExp(`[\\p{L},]\\s+${name.split(/\s+/)[0]}(?!\\p{L})`, "u").test(text)) return [name];
    const rest = name.split(/\s+/).slice(1).join(" ").replace(/^(?:d[aeo]s?|e)\s+/, ""); return rest ? [rest] : [];
  }).filter(name => name.length > 2);
}
/** The words of the search. "Lula diz que…" → "Luiz Inácio Lula da Silva". */
export function photoSubject(title: string, text = "", suggested = ""): string {
  const head = ` ${plain(title)} `, known = KNOWN.filter(([short]) => head.includes(` ${short} `)).sort((a, b) => head.indexOf(` ${a[0]} `) - head.indexOf(` ${b[0]} `) || b[0].length - a[0].length);
  // "Flávio Bolsonaro" is not Jair: the longer name wins where both are found.
  const person = known.find(([short]) => !known.some(([other]) => other !== short && other.includes(short)));
  if (person) return person[1];
  if (suggested.trim()) return suggested.trim();
  const all = names(title, text);
  for (const name of all.filter(name => !NOT_PEOPLE.test(plain(name)))) {
    if (name.includes(" ")) return name;
    // Only the surname in the headline: the article usually brings the whole name.
    const whole = new RegExp(`(\\p{Lu}[\\p{L}'’-]+(?:${LINK}\\p{Lu}[\\p{L}'’-]+)*\\s+(?:d[aeo]s?\\s+)?${name})(?!\\p{L})`, "u").exec(text)?.[1];
    return whole && whole.split(/\s+/).length <= 5 ? whole : name;
  }
  return all[0] ?? "";
}
