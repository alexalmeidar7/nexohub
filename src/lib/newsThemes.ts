/** Subjects of the news: the drawing of the ready art and the shelves of the station's photos. Drawings: Lucide (ISC). */
export const NEWS_THEMES = {
  economia: { name: "Economia", words: /salario|economia|economic|dolar|inflacao|imposto|preco|mercado financeiro|juros|selic|banco central|bolsa famil|inss|aposenta|emprego|pib|fgts|gasolina|combustivel|receita federal|ipva|iptu/, art: '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>' },
  policia: { name: "Polícia", words: /policia|preso|prisao|crime|homicidio|assalt|roubo|furto|trafico|delegac|assassin|suspeito|operacao policial|\bpm\b|\bprf\b|golpe|tiroteio|feminicidio/, art: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>' },
  clima: { name: "Clima", words: /chuva|temporal|previsao do tempo|\btempo\b|calor|frente fria|temperatura|seca|umidade|inmet|enchente|alagament|granizo|ventania/, art: '<path d="M12 2v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="M20 12h2"/><path d="m19.07 4.93-1.41 1.41"/><path d="M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M3 20a5 5 0 1 1 8.9-4H13a3 3 0 0 1 2 5.24"/><path d="M11 20v2"/><path d="M7 19v2"/>' },
  transito: { name: "Trânsito", words: /transito|acidente|rodovia|\bbr[- ]?\d{3}|colisao|capot|detran|cnh|interdi[cç]|onibus|pedagio|congestion/, art: '<path d="M9.3 6.2a4.55 4.55 0 0 0 5.4 0"/><path d="M7.9 10.7c.9.8 2.4 1.3 4.1 1.3s3.2-.5 4.1-1.3"/><path d="M13.9 3.5a1.93 1.93 0 0 0-3.8-.1l-3 10c-.1.2-.1.4-.1.6 0 1.7 2.2 3 5 3s5-1.3 5-3c0-.2 0-.4-.1-.5Z"/><path d="m7.5 12.2-4.7 2.7c-.5.3-.8.7-.8 1.1s.3.8.8 1.1l7.6 4.5c.9.5 2.1.5 3 0l7.6-4.5c.7-.3 1-.7 1-1.1s-.3-.8-.8-1.1l-4.7-2.8"/>' },
  politica: { name: "Política", words: /presidente|governador|prefeit|deputad|senador|senado|camara|vereador|eleic|ministro|decreto|projeto de lei|\bstf\b|\btse\b|congresso|governo|partido/, art: '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>' },
  saude: { name: "Saúde", words: /saude|hospital|vacina|dengue|\bsus\b|medico|doenca|virus|covid|gripe|\bupa\b|remedio|anvisa/, art: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"/>' },
  esporte: { name: "Esporte", words: /futebol|campeonat|brasileirao|libertadores|copa|selecao|goias esporte|vila nova|atletico|gol\b|tecnico do|jogador|olimpiad|esporte|corrida/, art: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>' },
  educacao: { name: "Educação", words: /escola|educacao|enem|universidade|estudante|professor|vestibular|\bmec\b|matricula|aula/, art: '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>' },
  cultura: { name: "Cultura", words: /show|festival|musica|cinema|cultura|teatro|artista|cantor|exposicao|carnaval|filme/, art: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>' },
  geral: { name: "Notícia", words: null, art: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>' },
} as const;
export type NewsTheme = keyof typeof NEWS_THEMES;
const plain = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
/** The subject with more words in the title (which counts more) and in the text. */
export function newsTheme(title: string, text = ""): NewsTheme {
  const head = plain(title), body = plain(text).slice(0, 1500);
  let best: NewsTheme = "geral", score = 0;
  for (const [key, theme] of Object.entries(NEWS_THEMES) as [NewsTheme, (typeof NEWS_THEMES)[NewsTheme]][]) {
    if (!theme.words) continue;
    const all = new RegExp(theme.words.source, "g"), points = (head.match(all)?.length ?? 0) * 4 + Math.min(4, body.match(all)?.length ?? 0);
    if (points > score) { best = key; score = points; }
  }
  return best;
}
