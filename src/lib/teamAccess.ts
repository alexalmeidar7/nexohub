// The team accesses of the station (offline House Mix): what each function may open and what it is called.
export type TeamProfile = "locutor" | "recepcao" | "producao" | "comercial" | "opec" | "vmix" | "player";
export type TeamDevice = { id: string; label: string; online: boolean; since: string; used?: string | null };
export type TeamCard = { profile: TeamProfile; email: string; key: string; modules: string[]; computers: TeamDevice[] };
export type TeamList = { online: { enabled: boolean; state: "off" | "starting" | "on" | "error"; reason: string | null; host: string | null } | null; profiles: TeamCard[]; devices: (TeamDevice & { email: string | null; waiting: boolean })[] };

export const TEAM_NAMES: Record<TeamProfile, { name: string; about: string; color: string }> = {
  locutor: { name: "Locutor", about: "Estúdio e no ar", color: "#7C3AED" },
  recepcao: { name: "Recepção", about: "Atendimento e cadastros", color: "#0095C2" },
  producao: { name: "Produção", about: "Conteúdo e pauta", color: "#D98200" },
  comercial: { name: "Comercial", about: "Vendas e patrocínios", color: "#16A34A" },
  opec: { name: "OPEC", about: "Programação comercial", color: "#DB2777" },
  vmix: { name: "vMix Control", about: "Programa separado do vMix Control", color: "#0055FF" },
  player: { name: "Player", about: "Programa separado do Player", color: "#0F766E" },
};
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
/** Typed key as K7M4-P2X9. */
export function formatTeamKey(value: string) {
  const text = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return text.length > 4 ? text.slice(0, 4) + "-" + text.slice(4) : text;
}
export const accessMessage = (card: TeamCard) => `Acesso ${TEAM_NAMES[card.profile].name} do House Mix\n\nE-mail: ${card.email}\nSenha: a mesma da rádio\nChave: ${card.key}\n\nA chave só é pedida na primeira vez em cada computador, dentro da rádio.`;
export function teamJoinMessage(reason: unknown) {
  const text = String((reason as Error)?.message ?? reason);
  if (text.includes("team_key_format")) return "A chave tem 8 letras e números, como K7M4-P2X9. Confira no computador principal.";
  if (text.includes("team_email")) return "Use o e-mail de equipe que está no computador principal, em Configurações.";
  if (text.includes("team_refused")) return "O e-mail ou a chave não conferem. Copie de novo no computador principal, em Configurações, Acesso de equipe.";
  if (text.includes("team_locked")) return "Muitas tentativas com a chave errada. Aguarde 10 minutos e tente de novo.";
  if (text.includes("remote_not_found")) return "Este computador está fora da rede da rádio, e o acesso de fora está desligado lá. No computador principal, ligue o House Mix Online em Configurações, Computadores e acesso de equipe.";
  if (/remote_(?:offline|unreachable)/.test(text)) return "O computador principal da rádio não respondeu. Confira se ele está ligado, com o House Mix aberto e com internet.";
  if (text.includes("remote_refused")) return "A rádio não autorizou este computador.";
  if (text.includes("remote_many")) return "Muitas tentativas. Aguarde 15 minutos e tente de novo.";
  if (text.includes("invalid_credentials")) return "A senha não confere. Use a senha da rádio.";
  if (text.includes("team_not_found")) return "Não encontrei o computador principal. Na rádio: confira se ele está ligado e se a rede da rádio está aberta em Configurações. Fora da rádio: ligue lá o House Mix Online.";
  if (text.includes("team_station_not_ready")) return "O computador principal ainda não terminou de carregar os dados da rádio.";
  return "Não foi possível entrar com a chave. Tente de novo.";
}
