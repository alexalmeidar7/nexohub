import { toast } from "sonner";
import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import { hourSeconds, wholeSchedule } from "./programHours";

type Data = Record<string, unknown>;
type Stored = { id: string; version: number; data: Data };
type Program = Parameters<typeof wholeSchedule>[0][number];
/** The record that says this station was already adjusted, with the hours as they were. */
export const WHOLE_HOURS_ID = "5e1f0a52-9f7c-4b0e-8a65-1c1c0c9b7a11";
const FIELDS = ["nome", "estudio", "horario_inicio", "horario_fim", "dias_semana", "ativo", "descricao", "apresentador_id", "apresentadores_ids", "variavel", "data_variavel", "deleted_at", "selo", "capa", "thumb", "classificacao_etaria", "tipo_programa"];

/**
 * Once per station: 14:01-16:58 becomes 14:00-17:00. Until 1.0.137 a programme could not end at the hour the next one starts,
 * so the grids have gaps with nothing on air. The vMix preset set to the old start follows the programme.
 */
export async function adjustWholeHours(request: LocalProgramsRequest): Promise<number> {
  const content = await request("commercial-list", "station-content") as { rows: Stored[] };
  if (!Array.isArray(content?.rows)) throw new Error("invalid_commercial_page");
  if (content.rows.some(row => row.id === WHOLE_HOURS_ID)) return 0;
  const { programs } = await request("list") as { programs: Stored[] };
  if (!Array.isArray(programs)) throw new Error("invalid_local_programs");
  const known = new Map(programs.map(row => [row.id, row]));
  const changes = wholeSchedule(programs.map(row => ({ ...row.data, id: row.id, dias_semana: Array.isArray(row.data.dias_semana) ? row.data.dias_semana : [] }) as unknown as Program));
  // First the record with the old hours; without it nothing changes.
  await request("commercial-save", { domain: "station-content", id: WHOLE_HOURS_ID, expectedVersion: 0, operationId: crypto.randomUUID(), inactive: false,
    data: { kind: "program_hours", row: { at: new Date().toISOString(), before: changes.map(({ row }) => ({ id: row.id, horario_inicio: row.horario_inicio, horario_fim: row.horario_fim })) } } });
  const presets = changes.length ? ((await request("commercial-list", "vmix-presets").catch(() => null)) as { rows?: Stored[] } | null)?.rows ?? [] : [];
  let done = 0;
  for (const { row, horario_inicio, horario_fim } of changes) {
    const { version, data } = known.get(row.id)!;
    try {
      await request("write", { id: row.id, operation_id: crypto.randomUUID(), expected_version: version,
        program: { ...Object.fromEntries(FIELDS.filter(field => data[field] !== undefined).map(field => [field, data[field]])), horario_inicio, horario_fim } });
      done++;
      for (const preset of presets) if (preset.data.programa_id === row.id && preset.data.custom_horario && hourSeconds(preset.data.custom_horario) === hourSeconds(row.horario_inicio)) {
        await request("commercial-save", { domain: "vmix-presets", id: preset.id, expectedVersion: preset.version, operationId: crypto.randomUUID(), inactive: false, data: { custom_horario: horario_inicio } });
      }
    } catch (error) { console.warn("[Horários]", row.nome, error); }
  }
  return done;
}

export function startWholeHours(request: LocalProgramsRequest): () => void {
  let live = true, timer = 0;
  const run = async (wait: number) => {
    try {
      const count = await adjustWholeHours(request);
      if (live && count) toast.success(count === 1 ? "1 programa foi ajustado para a hora cheia." : `${count} programas foram ajustados para a hora cheia.`, { description: "Agora um termina na mesma hora em que o outro começa. Confira em Cadastros, Programas.", duration: 20_000 });
    } catch (error) { console.warn("[Horários]", error); if (live) timer = window.setTimeout(() => void run(Math.min(wait * 2, 600_000)), wait); }
  };
  timer = window.setTimeout(() => void run(30_000), 6000);
  return () => { live = false; window.clearTimeout(timer); };
}
