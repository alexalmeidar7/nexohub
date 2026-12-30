export interface DesktopRelease {
  version: string;
  publishedAt: string;
  downloadUrl: string;
  releaseUrl: string;
  sizeBytes: number;
  changes: string[];
  locutorVersion?: string;
  locutorDownloadUrl?: string;
  locutorSizeBytes?: number;
  locutorPublishedAt?: string;
  modules?: Partial<Record<SeparateModule, { version: string; downloadUrl: string; publishedAt: string }>>;
}
export type SeparateModule = "vmix" | "player";
const MODULE_FILES: Record<SeparateModule, RegExp> = { vmix: /^House-Mix-vMix-Control-(\d+\.\d+\.\d+)-Setup\.exe$/, player: /^House-Mix-Player-(\d+\.\d+\.\d+)-Setup\.exe$/ };

export const HMD_LATEST_RELEASE_API =
  "https://api.github.com/repos/alexalmeidar7/nexohub/releases/latest";

export const HMD_RELEASES_API = "https://api.github.com/repos/alexalmeidar7/nexohub/releases?per_page=12";

/** Newest first; only complete official releases. */
export function parseDesktopReleases(value: unknown): DesktopRelease[] {
  const order = (version: string) => version.split(".").reduce((total, part) => total * 10_000 + Number(part), 0);
  return Array.isArray(value) ? value.flatMap(item => parseLatestDesktopRelease(item) ?? []).sort((a, b) => order(b.version) - order(a.version)) : [];
}
export const compareVersions = (a: string, b: string) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

// What each version changed, kept in the program: the page also works without internet.
const KNOWN_RELEASE_CHANGES: Record<string, string[]> = {
  "1.0.140": [
    "Primeiro acesso novo: entre com e-mail e senha, e o House Mix descobre se este computador é o principal ou um secundário.",
    "Nome e avatar em cada computador, com troca de pessoa pela senha.",
    "Equipe e acessos: uma senha própria para cada função, sem a chave. Quem já está ligado continua aberto.",
    "Troca de locutor pela foto, no módulo Locutor: vale só para o programa que está no ar e volta sozinha.",
    "vMix Control: medidor de áudio master ao lado do vídeo, sem barras pretas, e capa da música com cantos arredondados.",
    "vMix Control: o botão Transmitir mostra o vídeo do estúdio nos outros computadores da rádio.",
    "Som quando o locutor pontua, com liga e desliga, volume e teste. Vem desligado.",
    "Roteiros: a aba Hoje mostra só os programas que têm roteiro.",
  ],
  "1.0.139": [
    "Editor de Vídeo novo: acompanha o canal do YouTube e corta só o trecho que você marcar, com imagem e som.",
    "Cortes em 9:16, em 16:9 ou nos dois, com enquadramento, fila, pasta automática e histórico.",
    "O editor também corta vídeo do computador, como a gravação do vMix.",
    "vMix Control e Player agora têm instalador próprio, nesta página.",
    "Locutor, vMix Control e Player funcionam dentro e fora da rede da rádio, e trocam sozinhos.",
    "Fora da rádio, cada computador é autorizado uma vez no computador principal.",
    "Link Bio: o que você salva vai para a internet em segundos, e a tela mostra se já publicou.",
    "Redes Sociais: conectar o Instagram com um botão e publicar foto no feed e nos stories.",
  ],
  "1.0.138": [
    "Roteiros com tela nova: programas do dia de um lado e o roteiro inteiro do outro.",
    "Criar e editar roteiro na própria tela, sem abrir outra janela.",
    "O subtítulo e a foto que faltavam chegam sozinhos ao vMix depois de salvar.",
    "A escalada também leva o subtítulo no XML.",
    "Artes: logo sem fundo, com fundo quadrado ou em círculo, na cor que você escolher.",
    "Programas em hora cheia: um termina e o outro começa no mesmo horário. A grade antiga é ajustada sozinha.",
    "Rádio em outro fuso: programa no ar, XML e vMix seguem o horário dela.",
    "Locutor: teclado do vMix em três tipos, na tela ou no teclado do computador.",
    "Locutor: pontos do apresentador na foto, subindo a cada comando.",
    "vMix Control: topo novo, com as cores da capa, foto maior, relógio e tempo do programa.",
    "Link Bio: a logo do patrocinador do programa voltou.",
  ],
  "1.0.137": [
    "Roteiro agora é Jornalismo, com menu ao lado: Roteiros e Auto Pauta.",
    "Auto Pauta: na hora da reunião, as notícias já chegam com imagem, título, subtítulo, resumo e texto.",
    "Aprove, corrija ou recuse, e mande para o roteiro, para a arte ou para os dois.",
    "Fontes nacionais prontas. Adicione, apague, desligue ou mude a ordem quando quiser.",
    "Artes de feed e stories em três modelos, com a marca da rádio e botão Baixar.",
    "Criar arte também dentro do roteiro: uma notícia ou o bloco inteiro.",
  ],
  "1.0.136": [
    "O botão Atualizar agora volta a funcionar.",
    "House Mix e vMix Control fecham na hora.",
    "Esta página mostra a versão nova assim que ela sai.",
    "O mini player volta para a home e toca os canais da rádio.",
    "Módulo do Locutor com o banco da rádio e atualização própria.",
    "Relatório de audiência volta a ler o áudio e o vídeo.",
    "Roteiro com tela nova: lista com fotos e edição ao lado, com prévia da tarja.",
    "Roteiro: subtítulo liga e desliga para todas as notícias, e a foto procura quem está no título.",
    "Notícias de fontes volta a carregar e traz a matéria inteira com a foto.",
    "Música no Ar lê também o arquivo do MediaTouch.",
    "vMix Control: apresentadores do mesmo programa com a mesma pontuação.",
  ],
  "1.0.135": [
    "House Mix Online de volta: use fora da rádio, no celular ou no computador.",
    "Cada aparelho só entra depois de autorizado no computador principal.",
    "Liga e desliga em Configurações, Computadores e acesso de equipe.",
  ],
  "1.0.134": [
    "vMix Control: foto e pontos do locutor, capa ao lado da música e tamanho dos botões.",
    "Páginas minimizadas voltam para a barra de baixo e abrem como você deixou.",
    "Bloqueadas: marque várias de uma vez e veja todas na lista.",
    "Roteiro lê mais sites, nunca deixa notícia sem imagem e melhora a tarja e o subtítulo.",
    "Nomes de músicas antigas com o acento perdido são consertados sozinhos.",
  ],
  "1.0.133": [
    "Acesso de equipe com chave curta: Locutor, Recepção, Produção, Comercial e OPEC.",
    "House Mix Locutor funciona sem internet, pela rede da rádio.",
    "vMix Control em tela cheia, com o vídeo grande à esquerda e reconexão sozinha.",
    "Robô de limpeza tira vinhetas, comerciais e programas da lista de músicas.",
    "Esta página guarda as versões anteriores e deixa voltar para elas.",
  ],
  "1.0.132": [
    "Agenda abre no primeiro evento da semana.",
    "Cenários por imagem como TVs na parede.",
    "Link do Cenário Interativo para o vMix, sem internet.",
    "Gestor de Site, Redes Sociais e Atendimento no banco da rádio.",
  ],
  "1.0.31": [
    "Atualização automática do HMD agendada para 00h30, com download antecipado.",
    "Reconexão da leitura local de XML/TXT após a primeira seleção no Windows.",
    "Restauração do vMix Control no estúdio anterior após atualizar o aplicativo.",
    "Menos leituras e gravações repetidas no Supabase.",
  ],
};

export const knownChanges = (version: string) => KNOWN_RELEASE_CHANGES[version] ?? [];

export function getDesktopReleaseChanges(body: unknown, version: string): string[] {
  // The text of the program comes first: the one published with the older versions has no accents.
  if (KNOWN_RELEASE_CHANGES[version]) return KNOWN_RELEASE_CHANGES[version];
  if (typeof body !== "string" || !body.trim()) return [];

  // GitHub generates short, human-readable release notes from merged PRs.
  // Strip markdown links and attribution without executing remote HTML.
  const result: string[] = [];
  let contributorSection = false;
  for (const original of body.split(/\r?\n/)) {
    const line = original.trim();
    if (/^#{1,4}\s+/.test(line)) {
      contributorSection = /new contributors/i.test(line);
      continue;
    }
    if (contributorSection || !/^[-*]\s+/.test(line)) continue;
    const cleaned = line
      .replace(/^[-*]\s+/, "")
      .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\s+by\s+@[\w-]+\s+in\s+https?:\/\/\S+/i, "")
      .replace(/https?:\/\/github\.com\/\S+/g, "")
      .trim();
    if (cleaned && cleaned.length <= 300) result.push(cleaned);
    if (result.length >= 14) break;
  }
  return result;
}

export function parseLatestDesktopRelease(value: unknown): DesktopRelease | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const release = value as Record<string, unknown>;
  if (release.draft === true || release.prerelease === true) return null;
  const match = typeof release.tag_name === "string"
    ? /^v(\d+\.\d+\.\d+)$/.exec(release.tag_name)
    : null;
  if (!match) return null;
  const version = match[1];
  const publishedAt = typeof release.published_at === "string" ? release.published_at : "";
  if (!publishedAt || Number.isNaN(Date.parse(publishedAt))) return null;
  const expectedName = `House-Mix-Desktop-${version}-Setup.exe`;
  const expectedUrl =
    `https://github.com/alexalmeidar7/nexohub/releases/download/v${version}/${expectedName}`;
  const asset = Array.isArray(release.assets)
    ? release.assets.find((item: unknown) => {
        const candidate = item as Record<string, unknown> | null;
        return candidate?.name === expectedName &&
          candidate?.browser_download_url === expectedUrl &&
          typeof candidate?.size === "number" && candidate.size > 0;
      }) as Record<string, unknown> | undefined
    : undefined;
  if (!asset) return null;
  // The Locutor has its own version: a House Mix release may carry the same Locutor of the release before.
  const locutor = (release.assets as Record<string, unknown>[]).find(item => /^House-Mix-Locutor-Standalone-\d+\.\d+\.\d+-Setup\.exe$/.test(String(item?.name)) &&
    item.browser_download_url === `https://github.com/alexalmeidar7/nexohub/releases/download/v${version}/${item.name}` && typeof item.size === "number" && item.size > 0);
  const modules: DesktopRelease["modules"] = {};
  for (const [name, pattern] of Object.entries(MODULE_FILES) as [SeparateModule, RegExp][]) {
    const found = (release.assets as Record<string, unknown>[]).find(item => pattern.test(String(item?.name)) && item.browser_download_url === `https://github.com/alexalmeidar7/nexohub/releases/download/v${version}/${item.name}` && typeof item.size === "number" && item.size > 0);
    if (found) modules[name] = { version: pattern.exec(String(found.name))![1], downloadUrl: String(found.browser_download_url), publishedAt: typeof found.updated_at === "string" ? found.updated_at : publishedAt };
  }
  const locutorUrl = String(locutor?.browser_download_url ?? ""), locutorVersion = /-(\d+\.\d+\.\d+)-Setup/.exec(String(locutor?.name))?.[1];
  return {
    version,
    publishedAt,
    downloadUrl: expectedUrl,
    releaseUrl: `https://github.com/alexalmeidar7/nexohub/releases/tag/v${version}`,
    sizeBytes: asset.size as number,
    changes: getDesktopReleaseChanges(release.body, version),
    ...(Object.keys(modules).length ? { modules } : {}),
    ...(locutor ? { locutorVersion, locutorDownloadUrl: locutorUrl, locutorSizeBytes: locutor.size as number, locutorPublishedAt: typeof locutor.updated_at === "string" && !Number.isNaN(Date.parse(locutor.updated_at)) ? locutor.updated_at : typeof locutor.created_at === "string" && !Number.isNaN(Date.parse(locutor.created_at)) ? locutor.created_at : publishedAt } : {}),
  };
}
