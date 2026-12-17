export function noticiasComCampoFixo<T extends { titulo: string; imagemUrl: string; escalada: boolean; resumo?: string; texto_materia?: string; subtitulo?: string }>(
  noticias: T[],
  campoFixo: unknown,
  primeiroBloco: boolean,
) {
  const fixo = primeiroBloco && typeof campoFixo === "string" ? campoFixo.trim() : "";
  const fixed: { titulo: string; imagemUrl: string; resumo: string; texto_materia: string; escalada: boolean; subtitulo?: string } = { titulo: fixo, imagemUrl: "", resumo: "", texto_materia: "", escalada: false };
  return fixo
    ? [fixed, ...noticias]
    : noticias;
}
