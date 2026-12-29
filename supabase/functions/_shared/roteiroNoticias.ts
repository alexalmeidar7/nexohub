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
/** The subtitle of an opening headline is the one of its news item. */
export function subtituloDaEscalada(blocos: { noticias?: { titulo?: string; subtitulo?: string }[] }[], titulo: string): string {
  const igual = (texto: unknown) => String(texto ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR"), nome = igual(titulo);
  return nome ? blocos.flatMap(b => b?.noticias ?? []).find(n => igual(n?.titulo) === nome && n.subtitulo?.trim())?.subtitulo?.trim() ?? "" : "";
}
