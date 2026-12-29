/** The video editor: what the program answers (desktop/video-editor.cjs) and the arithmetic of the cuts. */
export type Format = "9:16" | "16:9";
export type Channel = { name: string; playlist: string | null; playlists: { id: string; title: string }[] };
export type Job = { id: string; name: string; format: Format; title: string; thumb: string | null; state: "queued" | "working" | "failed"; percent: number; step: "" | "download" | "render"; reason?: string };
export type Done = { id: string; name: string; format: Format; title: string; thumb: string | null; seconds: number; size: number; at: number; file: string; missing: boolean };
export type EditorState = { ready: boolean; channel: Channel | null; folder: string; auto: boolean; channelError: string | null; loading: boolean; queue: Job[]; history: Done[] };
export type Video = { id: string; title: string; duration: number | null; day: string | null; live: boolean; fresh: boolean; thumb: string };
export type Opened = { key: string; kind: "youtube" | "file"; title: string; duration: number | null; thumb: string | null; player?: string; video?: string; needsCopy?: boolean };
export type Cut = { id: string; name: string; start: number; end: number; x: number; formats: Format[] };

export const askEditor = <T,>(operation: string, value?: unknown) => {
  const call = window.houseMixDesktop?.videoEditor;
  return call ? call(operation, value) as Promise<T> : Promise.reject(new Error("editor_unavailable"));
};
export const MIN_CUT = .5, MAX_CUT = 3600, NEW_CUT = 30;
const tenth = (value: number) => Math.round(value * 10) / 10;
export function clock(seconds: number, tenths = false) {
  const value = Math.max(0, tenths ? tenth(seconds) : Math.floor(seconds)), h = Math.floor(value / 3600), m = Math.floor(value % 3600 / 60), s = value % 60, two = (n: number) => String(n).padStart(2, "0");
  return `${two(h)}:${two(m)}:${tenths ? s.toFixed(1).padStart(4, "0").replace(".", ",") : two(Math.floor(s))}`;
}
export function length(seconds: number) {
  const value = Math.round(seconds), h = Math.floor(value / 3600), m = Math.floor(value % 3600 / 60), s = value % 60;
  return h ? `${h}h${String(m).padStart(2, "0")}` : m ? `${m}min${s ? String(s).padStart(2, "0") : ""}` : `${s}s`;
}
export const short = (seconds: number | null) => { if (!seconds) return ""; const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = Math.floor(seconds % 60), two = (n: number) => String(n).padStart(2, "0"); return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`; };
/** "Marcar início" and "Marcar fim": the other side only moves when the cut would turn over. */
export function mark(cut: Cut, side: "start" | "end", at: number, duration: number): Cut {
  const top = duration || Infinity, time = tenth(Math.min(top, Math.max(0, at)));
  if (side === "start") { const start = Math.min(time, tenth(top - MIN_CUT)); return { ...cut, start, end: cut.end - start >= MIN_CUT ? tenth(Math.min(cut.end, start + MAX_CUT)) : tenth(Math.min(top, start + NEW_CUT)) }; }
  const end = Math.max(time, MIN_CUT); return { ...cut, end, start: end - cut.start >= MIN_CUT ? tenth(Math.max(cut.start, end - MAX_CUT)) : tenth(Math.max(0, end - NEW_CUT)) };
}
export const newCut = (at: number, duration: number, number: number): Cut => { const top = duration || Infinity, start = tenth(Math.max(0, Math.min(at, top - MIN_CUT))); return { id: crypto.randomUUID(), name: `Corte ${number}`, start, end: tenth(Math.min(top, start + NEW_CUT)), x: .5, formats: ["9:16"] }; };
export function validCuts(value: unknown): Cut[] {
  return Array.isArray(value) ? value.filter(cut => cut && typeof cut.id === "string" && typeof cut.name === "string" && Number.isFinite(cut.start) && Number.isFinite(cut.end) && cut.end - cut.start >= MIN_CUT && Array.isArray(cut.formats)).slice(0, 60) as Cut[] : [];
}
export const total = (cuts: Cut[]) => cuts.reduce((sum, cut) => sum + cut.formats.length, 0);
/** The stretch of the video that the drawing shows: it follows the needle without jumping at every second. */
export function windowAt(time: number, from: number, size: number, duration: number) {
  if (!duration || duration <= size) return 0;
  const edge = size * .08, next = time < from + edge || time > from + size - edge ? time - size * .3 : from;
  return Math.min(duration - size, Math.max(0, next));
}
const PROBLEMS: Record<string, string> = {
  tools: "Os programas de vídeo não foram encontrados. Instale o House Mix de novo.", blocked: "O YouTube bloqueou o acesso por um tempo. Tente mais tarde ou use o arquivo do computador.",
  private: "Este vídeo é privado, tem restrição ou saiu do ar.", live: "A live ainda não terminou. Espere o YouTube deixar o vídeo pronto.", offline: "Sem internet neste computador.", disk: "O disco está cheio.",
  file_missing: "O arquivo do vídeo não está mais na pasta.", render_incomplete: "O vídeo saiu incompleto. Tente de novo.", youtube: "O YouTube não entregou o vídeo. Tente de novo ou use o arquivo do computador.",
};
export const problem = (reason: unknown) => {
  const text = String((reason as Error)?.message ?? reason ?? "");
  if (/invalid_channel/.test(text)) return "Não reconheci esse canal. Cole o link do canal ou da playlist, como youtube.com/@suaradio.";
  if (/invalid_video/.test(text)) return "Cole o link de um vídeo do YouTube.";
  if (/invalid_file/.test(text)) return "Este arquivo não abriu como vídeo.";
  const code = /copy_(\w+)/.exec(text)?.[1] ?? Object.keys(PROBLEMS).find(key => new RegExp(`\\b${key}\\b`).test(text));
  return PROBLEMS[code ?? ""] ?? "Não foi possível fazer isso agora. Tente de novo.";
};
export const size = (bytes: number) => bytes >= 1_073_741_824 ? `${(bytes / 1_073_741_824).toFixed(1).replace(".", ",")} GB` : `${Math.max(1, Math.round(bytes / 1_048_576))} MB`;
