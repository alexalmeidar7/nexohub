// Shows on screen only messages already written in Portuguese; technical codes and English errors become a plain notice.
export function localErrorText(text: string): string {
  if (!text) return text;
  if (/[À-ú]/.test(text) || /\b(não|de|da|do|para|com|sem|em)\b/i.test(text)) return text;
  return "Não foi possível concluir agora. Tente de novo.";
}
