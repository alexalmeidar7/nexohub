// The clock of the station: "Fuso horário" of Dados da empresa. A radio in Mato Grosso do Sul is one hour behind Brasília, and
// its programmes, scripts and interactions are registered in its own hours.
export const DEFAULT_ZONE = "America/Sao_Paulo";
export function validZone(value) {
  if (typeof value !== "string" || !value) return DEFAULT_ZONE;
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return value; } catch { return DEFAULT_ZONE; }
}
export async function stationZone(db, tenant) {
  const [row] = await db`SELECT data->>'timezone' AS zone FROM housemix_commercial_records
    WHERE tenant_id=${tenant} AND domain='station-profile' AND NOT inactive LIMIT 1`;
  return validZone(row?.zone);
}
