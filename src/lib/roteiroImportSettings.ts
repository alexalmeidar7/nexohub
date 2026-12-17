export interface RoteiroHeadlineSettings { titleLimit: number; subtitleLimit: number; subtitleEnabled: boolean }
export const DEFAULT_HEADLINE_SETTINGS: RoteiroHeadlineSettings = { titleLimit: 120, subtitleLimit: 160, subtitleEnabled: false };
export function normalizeHeadlineSettings(raw: unknown): RoteiroHeadlineSettings {
  const value = raw && typeof raw === "object" ? raw as Partial<RoteiroHeadlineSettings> : {};
  const limit = (n: unknown, fallback: number) => typeof n === "number" && Number.isFinite(n) ? Math.max(10, Math.min(500, Math.floor(n))) : fallback;
  return { titleLimit: limit(value.titleLimit, 120), subtitleLimit: limit(value.subtitleLimit, 160), subtitleEnabled: value.subtitleEnabled === true };
}
export function fitRoteiroText(raw: string, limit: number): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  const shortened = text.slice(0, limit - 1);
  const boundary = shortened.lastIndexOf(" ");
  return (boundary > 0 ? shortened.slice(0, boundary) : shortened).replace(/[.,;:!?\s]+$/, "") + "…";
}
export function complementarySubtitle(title: string, description: string, limit: number): string {
  const normalized = (text: string) => text.toLocaleLowerCase("pt-BR").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const main = normalized(title);
  const candidates = description.replace(/\s+/g, " ").trim().match(/[^.!?]+(?:[.!?]+|$)/g) || [];
  const sentence = candidates.find(part => { const text = normalized(part); return text.length > 10 && !main.includes(text) && !text.includes(main); });
  return sentence ? fitRoteiroText(sentence.trim(), limit) : "";
}
export interface ImportedRoteiroNews { titulo: string; link: string; imagemUrl: string; escalada: false; numero: number; subtitulo?: string; resumo?: string; texto_materia?: string }
export interface ImportedRoteiro { data: string; diasemana: string; fechamento: string; participantes: { nome: string; cargo: string; instagram: string }[]; blocos: { noticias: ImportedRoteiroNews[] }[] }
export function parseMonitoredRoteiro(xml: string): ImportedRoteiro {
  if (!xml.trim() || xml.length > 2_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("XML inválido ou muito grande.");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  if (!root || root.tagName !== "papocabeca" || doc.querySelector("parsererror")) throw Error("XML incompleto ou formato de roteiro incompatível.");
  const text = (el: Element, tag: string) => Array.from(el.children).find(c => c.tagName === tag)?.textContent?.trim() || "";
  const plain = (s: string) => s.replace(/[<>]/g, "");
  const url = (raw: string) => { if (!raw) return ""; try { const u = new URL(raw); if (["https:", "http:"].includes(u.protocol) && !u.username && !u.password) return u.href; } catch {} throw Error("URL inválida no roteiro."); };
  const num = (raw: string) => { if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1) throw Error("Numeração inválida no roteiro."); return Number(raw); };
  const children = (parent: Element, tag: string) => Array.from(parent.children).filter(c => c.tagName === tag);
  const participants = children(root, "participantes"), headlines = children(root, "manchetes");
  if (participants.length !== 1 || headlines.length !== 1) throw Error("Estrutura do roteiro incompleta.");
  const people = children(participants[0], "participante").map(p => ({ ordem: num(text(p,"ordem")), nome: plain(text(p,"nome")), cargo: [text(p,"funcao"), text(p,"descricao")].filter(Boolean).map(plain).join(" — "), instagram: plain(text(p,"instagram")) })).sort((a,b)=>a.ordem-b.ordem);
  if (people.some(p=>!p.nome) || people.length > 100) throw Error("Participantes inválidos.");
  const seen = new Set<string>();
  const groups = new Map<number, ImportedRoteiroNews[]>();
  for (const node of children(headlines[0], "manchete")) {
    const block = num(text(node,"bloco")), number = num(text(node,"numero"));
    const titulo = plain(text(node,"titulo"));
    const link = url(text(node,"link")), imagemUrl = url(text(node,"imagem"));
    const key = block + ":" + number;
    if (!titulo || block > 100 || seen.has(key)) throw Error("Manchete incompleta ou duplicada.");
    seen.add(key);
    const list = groups.get(block) || [];
    list.push({ titulo, link, imagemUrl, numero: number, escalada: false, subtitulo: plain(text(node,"subtitulo")) || undefined, resumo: plain(text(node,"resumo")) || undefined, texto_materia: plain(text(node,"texto_materia")) || undefined });
    groups.set(block,list);
  }
  if (!seen.size || seen.size > 500) throw Error("Nenhuma manchete válida ou limite excedido.");
  const order = [...groups.keys()].sort((a,b)=>a-b);
  if (order.some((n,i)=>n!==i+1)) throw Error("Blocos devem ser consecutivos, começando em 1.");
  const unique = new Set<string>();
  return { data: root.getAttribute("data") || "", diasemana: plain(root.getAttribute("diasemana") || ""), fechamento: root.getAttribute("fechamento") || "", participantes: people.filter(p=>{const key=p.nome.toLocaleLowerCase("pt-BR");if(unique.has(key))return false;unique.add(key);return true;}).map(({ordem,...p})=>p), blocos: order.map(n=>({noticias:groups.get(n)!.sort((a,b)=>a.numero-b.numero)})) };
}
