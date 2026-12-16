type ScheduleProgram = {
  id: string;
  nome: string;
  horario_inicio: string;
  horario_fim: string;
  dias_semana: string[];
  variavel: boolean;
  data_variavel: string | null;
};

const stations = new Set(String(import.meta.env.VITE_HOUSEMIX_GATEWAY_SCHEDULE_STATIONS ?? "")
  .toLowerCase().split(",").map(slug => slug.trim()).filter(slug => /^[a-z0-9][a-z0-9-]{1,62}$/.test(slug)));
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hour = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const inFlight = new Map<string, Promise<ScheduleProgram[] | null>>();

function isProgram(value: unknown): value is ScheduleProgram {
  const row = value as ScheduleProgram;
  return !!row && typeof row.id === "string" && uuid.test(row.id) &&
    typeof row.nome === "string" && !!row.nome.trim() && row.nome.length <= 160 &&
    typeof row.horario_inicio === "string" && hour.test(row.horario_inicio) &&
    typeof row.horario_fim === "string" && hour.test(row.horario_fim) &&
    Array.isArray(row.dias_semana) && row.dias_semana.length > 0 && row.dias_semana.length <= 7 &&
    row.dias_semana.every(day => typeof day === "string") &&
    typeof row.variavel === "boolean" && (row.data_variavel === null ||
      (typeof row.data_variavel === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.data_variavel)));
}

export async function resolveHouseMixSchedule(slug: string, owner: string, legacy: unknown) {
  const previous = Array.isArray(legacy) ? legacy : [];
  const key = slug.trim().toLowerCase();
  if (!stations.has(key) || typeof owner !== "string" || !uuid.test(owner)) return previous;
  const scope = key + "/" + owner;
  let request = inFlight.get(scope);
  if (!request) {
    request = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      try {
        const result = await fetch("/housemix-gateway/v1/stations/" + key + "/schedule", {
          signal: controller.signal, cache: "no-store", redirect: "error",
        });
        if (!result.ok) return null;
        const { slug: station, userId, programs } = await result.json();
        if (station !== key || userId !== owner || !Array.isArray(programs) ||
            programs.length > 500 || !programs.every(isProgram)) return null;
        return programs as ScheduleProgram[];
      } finally {
        clearTimeout(timeout);
      }
    })().catch(() => null).finally(() => inFlight.delete(scope));
    inFlight.set(scope, request);
  }
  const current = await request;
  if (!current) return previous;
  const metadata = new Map(previous.filter(row => row && typeof row.id === "string").map(row => [row.id, row]));
  return current.map(row => ({
    selo: null, capa: null, thumb: null, descricao: null, apresentador_id: null, estudio: "FM",
    ...metadata.get(row.id),
    id: row.id, nome: row.nome, horario_inicio: row.horario_inicio, horario_fim: row.horario_fim,
    dias_semana: row.dias_semana, variavel: row.variavel, data_variavel: row.data_variavel, ativo: true,
  }));
}
