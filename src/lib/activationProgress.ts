/** Overall progress of the long Plan A operations (prepare, import, activate, move database). */
export type OperationProgress = {
  operation?: string; phase: string; table?: string; step?: number; steps?: number; done?: number; total?: number;
  rows?: number; bytes?: number; files?: number; mediaBytes?: number; startedAt?: number; updatedAt?: number; finishedAt?: number;
  reason?: string; database?: string; media?: string; previous?: string; tables?: number; keptCopy?: string;
};

// Share of the whole operation owned by each phase: [start, end] in 0..1.
const RANGES: Record<string, Record<string, [number, number]>> = {
  prepare: { prepare: [0, 0.95], ready: [1, 1] },
  import: { source: [0, 0.45], media: [0.45, 0.7], programs: [0.7, 0.78], music: [0.78, 0.82], verify: [0.82, 1], verified: [1, 1] },
  move: { "move-check": [0, 0.02], "move-stop": [0.02, 0.04], "move-copy": [0.04, 0.5], "move-verify": [0.5, 0.92],
    "move-switch": [0.92, 0.94], "move-start": [0.94, 0.98], "move-cleanup": [0.98, 1], moved: [1, 1] },
};
RANGES.activate = { ...RANGES.import, active: [1, 1] };
// "Começar": prepare (new computer only), start the server, copy and verify, as one operation.
RANGES.start = { prepare: [0, 0.12], "start-runtime": [0.12, 0.16], source: [0.16, 0.55], media: [0.55, 0.76],
  programs: [0.76, 0.82], music: [0.82, 0.85], verify: [0.85, 1], verified: [1, 1] };

/** The four steps the operator sees during "Começar", in plain words. */
export const START_STEPS = ["Preparar o banco", "Ligar o banco", "Copiar os dados da rádio", "Conferir a cópia"] as const;
const START_STEP: Record<string, number> = { prepare: 0, "start-runtime": 1, source: 2, media: 2, programs: 2, music: 2, verify: 3, verified: 4 };
/** Index of the current step (0..3), or 4 when everything is done. */
export const startStep = (p?: OperationProgress) => (p ? START_STEP[p.phase] ?? 0 : 0);

/** One plain sentence for what is happening now (no technical names). */
export function simpleLine(p: OperationProgress): string {
  const count = (done?: number, total?: number) => total ? ` (${n(done ?? 0)} de ${n(total)})` : "";
  switch (p.phase) {
    case "prepare": return "Preparando o banco neste computador";
    case "start-runtime": return "Ligando o banco";
    case "source": return "Copiando os dados da rádio" + count(p.step, p.steps);
    case "media": return "Copiando músicas e imagens" + count(p.done, p.total);
    case "programs": return "Copiando a programação e os roteiros";
    case "music": return "Conferindo o histórico de músicas";
    case "verify": return "Conferindo a cópia" + count(p.done, p.total);
    case "verified": return "Tudo copiado e conferido";
    default: return "";
  }
}

const fraction = (done?: number, total?: number) => total && total > 0 ? Math.min(1, Math.max(0, (done ?? 0) / total)) : 0;

/** 0..100, summing every stage (tables + media + verification). */
export function overallPercent(p: OperationProgress | undefined): number {
  if (!p) return 0;
  const ranges = RANGES[p.operation ?? "import"] ?? RANGES.import;
  const range = ranges[p.phase];
  if (!range) return p.finishedAt && !p.reason ? 100 : 0;
  const [from, to] = range;
  let inner = 0;
  if (p.phase === "source" && p.steps) inner = Math.min(1, ((p.step ?? 1) - 1 + fraction(p.done, p.total)) / p.steps);
  else if (p.total) inner = fraction(p.done, p.total);
  else if (from === to) inner = 1;
  return Math.min(100, Math.round((from + (to - from) * inner) * 100));
}

export const formatDuration = (ms: number) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
};
export const formatMb = (bytes = 0) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(bytes / 1048576) + " MB";
export const formatGb = (bytes = 0) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(bytes / 1073741824) + " GB";

const PHASE_TEXT: Record<string, string> = {
  prepare: "Preparando o banco", ready: "Banco preparado", programs: "Importando programação e roteiros", music: "Validando histórico musical",
  verified: "Importação verificada", active: "Modo sem internet autorizado", "move-check": "Conferindo o banco atual", "move-stop": "Parando o banco deste computador",
  "move-switch": "Atualizando a configuração", "move-start": "Reiniciando e validando o banco no novo local", "move-cleanup": "Apagando a pasta antiga",
  moved: "Banco movido", cancelled: "Operação cancelada", failed: "Etapa interrompida",
};
const n = (value: number) => new Intl.NumberFormat("pt-BR").format(value);

/** Detail line: "Copiando tabelas 12 de 40: roteiros", "Baixando mídias 340 de 1.200"… */
export function detailLine(p: OperationProgress): string {
  switch (p.phase) {
    case "source": return `Copiando tabelas ${n(p.step ?? 1)} de ${n(p.steps ?? p.step ?? 1)}${p.table ? ": " + p.table : ""}`;
    case "media": return `Baixando mídias ${n(p.done ?? 0)} de ${n(p.total ?? 0)}`;
    case "verify": return `Verificando arquivos ${n(p.done ?? 0)} de ${n(p.total ?? 0)}`;
    case "move-copy": return `Copiando arquivos ${n(p.step ?? 0)} de ${n(p.steps ?? 0)}`;
    case "move-verify": return `Conferindo a cópia ${n(p.step ?? 0)} de ${n(p.steps ?? 0)}`;
    default: return PHASE_TEXT[p.phase] ?? "";
  }
}

export const running = (p?: OperationProgress) => !!p && !p.finishedAt && !["failed", "cancelled"].includes(p.phase);
export const STALL_MS = 60_000;
export const isWaiting = (p: OperationProgress | undefined, now: number) => running(p) && !!p?.updatedAt && now - p.updatedAt >= STALL_MS;

type Sample = { at: number; percent: number; bytes: number };
/** Moving average over the last 30 s: percent per second and bytes per second. */
export function createRateTracker(windowMs = 30_000) {
  let samples: Sample[] = [];
  return {
    add(at: number, percent: number, bytes: number) {
      const last = samples.at(-1);
      if (last && (percent < last.percent || at < last.at)) samples = [];
      if (!last || percent !== last.percent || bytes !== last.bytes || at - last.at >= 1000) samples.push({ at, percent, bytes });
      samples = samples.filter(sample => at - sample.at <= windowMs);
    },
    reset() { samples = []; },
    rates() {
      const first = samples[0], last = samples.at(-1);
      if (!first || !last || last.at - first.at < 3000) return null;
      const seconds = (last.at - first.at) / 1000;
      return { percentPerSecond: (last.percent - first.percent) / seconds, bytesPerSecond: Math.max(0, (last.bytes - first.bytes) / seconds) };
    },
    /** Remaining milliseconds, or null while there is no measurable speed. */
    remaining(percent: number) {
      const rate = this.rates();
      return rate && rate.percentPerSecond > 0 && percent < 100 ? ((100 - percent) / rate.percentPerSecond) * 1000 : null;
    },
  };
}

export const transferred = (p: OperationProgress) =>
  p.phase === "move-copy" || p.phase === "move-verify" ? (p.done ?? 0) : (p.mediaBytes || p.bytes || 0);
