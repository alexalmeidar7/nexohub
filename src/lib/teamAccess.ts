// The team accesses of the station (offline House Mix): what each function may open and what it is called.
export type TeamProfile = "locutor" | "recepcao" | "producao" | "comercial" | "opec" | "vmix" | "player";
export type TeamDevice = { id: string; label: string; online: boolean; since: string; used?: string | null };
export type TeamCard = { profile: TeamProfile; email: string; password: string; modules: string[]; computers: TeamDevice[] };
export type TeamList = { online: { enabled: boolean; state: "off" | "starting" | "on" | "error"; reason: string | null; host: string | null } | null; profiles: TeamCard[]; devices: (TeamDevice & { email: string | null; waiting: boolean })[] };

export const TEAM_NAMES: Record<TeamProfile, { name: string; about: string; color: string }> = {
  locutor: { name: "Locutor", about: "Estúdio e no ar", color: "#7C3AED" },
  recepcao: { name: "Recepção", about: "Atendimento e cadastros", color: "#0095C2" },
  producao: { name: "Produção", about: "Conteúdo e pauta", color: "#D98200" },
  comercial: { name: "Comercial", about: "Vendas e patrocínios", color: "#16A34A" },
  opec: { name: "OPEC", about: "Programação comercial", color: "#DB2777" },
  vmix: { name: "vMix Control", about: "Quem corta", color: "#0055FF" },
  player: { name: "Player", about: "Tela com a programação", color: "#0F766E" },
};
/** What goes in the computer of each one (page Downloads). */
export const TEAM_PROGRAMS: Record<TeamProfile, string> = { locutor: "House Mix Locutor", recepcao: "House Mix Desktop", producao: "House Mix Desktop", comercial: "House Mix Desktop", opec: "House Mix Desktop", vmix: "House Mix vMix Control", player: "House Mix Player" };
/** These open one program only: there is nothing to choose. */
export const TEAM_FIXED: ReadonlySet<TeamProfile> = new Set(["vmix", "player"]);
/** Only functions that open in the offline House Mix. */
export const TEAM_MODULES: { group: string; items: [key: string, label: string][] }[] = [
  { group: "Cadastros", items: [["programas", "Programas"], ["apresentadores", "Participantes"], ["ouvintes", "Ouvintes"], ["clientes", "Clientes"], ["previsao", "Cidade Tempo"]] },
  { group: "Roteiro, música e agenda", items: [["noticias", "Jornalismo"], ["musica", "Música no Ar"], ["agenda", "Agenda"], ["blitz", "Blitz"], ["sorteios", "Sorteios"]] },
  { group: "Comercial", items: [["testemunhais", "Citações"], ["promocoes", "Promoções"], ["logos", "Logos"], ["preroll", "Anúncios"], ["telapromo", "Tela do locutor"], ["configtelapromo", "Config da tela do locutor"]] },
  { group: "vMix", items: [["broadcast", "Broadcast"], ["cenario", "Cenários"], ["enquete", "Enquete"], ["batalha", "Batalha Musical"], ["quiz", "Quiz"]] },
  { group: "Site e atendimento", items: [["site", "Gestor de site"], ["playerconfig", "Player"], ["linkbio", "Link Bio"], ["redessociais", "Redes Sociais"], ["atendimento", "Atendimento"]] },
  { group: "Ferramentas", items: [["cortevideo", "Editor de vídeo"], ["tp", "Teleprompter"], ["relatorios", "Relatórios"]] },
];
const LABELS = new Map(TEAM_MODULES.flatMap(group => group.items));
export const teamModuleLabels = (modules: string[]) => modules.flatMap(key => LABELS.has(key) ? [LABELS.get(key)!] : []);
export function teamSummary(modules: string[], shown = 5) {
  const names = teamModuleLabels(modules);
  return names.length > shown + 1 ? `${names.slice(0, shown).join(", ")} e mais ${names.length - shown}` : names.join(", ") || "Nenhuma função escolhida";
}
/** Screens of the House Mix that a team access opens. */
export const teamPages = (modules: string[]) => new Set([...modules.map(key => key === "atendimento" ? "chatbot" : key)]);
export const isTeamEmail = (value: string) => /^(?:locutor|recepcao|producao|comercial|opec|vmix|player)\.[a-z0-9]{1,63}@housemix\.net$/.test(value.trim().toLowerCase());
/** The function of a team e-mail; null for the station's own login. */
export const teamOf = (email: string | null | undefined) => email && isTeamEmail(email) ? email.trim().toLowerCase().split(".")[0] as TeamProfile : null;
/** The message for who is going to use it. Without a card, the one of the whole station: its password is never written. */
export const accessMessage = (card: TeamCard | null, owner = "") => `Acesso do House Mix${card ? ", " + TEAM_NAMES[card.profile].name : ""}\n\n1. Baixe e instale o ${card ? TEAM_PROGRAMS[card.profile] : "House Mix Desktop"}.\n2. Entre com:\n${card ? card.email : owner}\n${card ? card.password : "a senha da rádio"}\n3. Coloque seu nome e avatar.\n\nO programa encontra a rádio sozinho.`;
export function teamJoinMessage(reason: unknown) {
  const text = String((reason as Error)?.message ?? reason);
  if (text.includes("team_email")) return "Este programa abre com o acesso dele. O e-mail está no computador principal, em Configurações, Equipe e acessos.";
  if (text.includes("team_refused")) return "O e-mail ou a senha não conferem. Confira na mensagem que você recebeu, ou no computador principal, em Configurações, Equipe e acessos.";
  if (text.includes("team_old_principal")) return "O computador principal está com uma versão anterior do House Mix. Atualize o principal e tente de novo.";
  if (text.includes("team_locked")) return "Muitas tentativas com a senha errada. Aguarde 10 minutos e tente de novo.";
  if (text.includes("remote_not_found")) return "Não encontrei o computador principal. Na rádio: confira se ele está ligado, com o House Mix aberto e na mesma rede. Fora da rádio: ligue lá o House Mix Online, em Configurações, Equipe e acessos.";
  if (/remote_(?:offline|unreachable)/.test(text)) return "O computador principal da rádio não respondeu. Confira se ele está ligado, com o House Mix aberto e com internet.";
  if (text.includes("remote_refused")) return "A rádio não autorizou este computador.";
  if (text.includes("remote_many")) return "Muitas tentativas. Aguarde 15 minutos e tente de novo.";
  if (text.includes("invalid_credentials")) return "A senha não confere. Confira no computador principal, em Configurações, Equipe e acessos.";
  if (text.includes("team_not_found")) return "Não encontrei o computador principal. Na rádio: confira se ele está ligado e se a rede da rádio está aberta em Configurações. Fora da rádio: ligue lá o House Mix Online.";
  if (text.includes("team_station_not_ready")) return "O computador principal ainda não terminou de carregar os dados da rádio.";
  return "Não foi possível entrar. Tente de novo.";
}
