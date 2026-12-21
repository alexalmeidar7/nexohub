/** Pure helpers for the Locutor live view: owner-scoped realtime filters and row patches. */
export type LiveRow = Record<string, unknown> & { id?: unknown };
export type RowChange = { eventType: string; new?: LiveRow | null; old?: LiveRow | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Realtime filter for the station's own rows, or null when the owner is unknown. */
export function ownerFilter(ownerIds: readonly string[]): string | null {
  const ids = [...new Set(ownerIds.filter(id => UUID.test(id)))].sort();
  if (!ids.length) return null;
  return ids.length === 1 ? `user_id=eq.${ids[0]}` : `user_id=in.(${ids.join(",")})`;
}

/**
 * Applies one change to a list keyed by `id`. An UPDATE is merged over the
 * known row, so columns the change omits keep their value. A row that stops
 * being accepted (other owner, inactive, ...) leaves the list. Returns the
 * same array when nothing changed.
 */
export function applyRowChange<T extends LiveRow>(rows: T[], change: RowChange, accept: (row: T) => boolean,
  compare?: (a: T, b: T) => number): T[] {
  const removing = change.eventType === "DELETE";
  const id = (removing ? change.old : change.new)?.id;
  if (id === undefined || id === null) return rows;
  const index = rows.findIndex(row => row.id === id);
  if (!removing && change.new) {
    const merged = (index < 0 ? { ...change.new } : { ...rows[index], ...change.new }) as T;
    if (accept(merged)) {
      const next = index < 0 ? [...rows, merged] : rows.map((row, i) => i === index ? merged : row);
      return compare ? next.sort(compare) : next;
    }
  }
  return index < 0 ? rows : rows.filter((_, i) => i !== index);
}

/** Ascending by a text/date column with nulls last, as PostgREST orders by default. */
export const byColumnNullsLast = <T extends LiveRow>(column: string) => (a: T, b: T) => {
  const x = a[column], y = b[column];
  if (x == null || x === "") return y == null || y === "" ? 0 : 1;
  if (y == null || y === "") return -1;
  return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
};

/** Fields of user_settings the Locutor shows. Everything else (music, dashboards) is ignored. */
export const LOCUTOR_SETTINGS_FIELDS = ["cenario_config", "weather_city", "weather_lat", "weather_lon"] as const;
export type SettingsView = { tela_promo_bg: string; weather: string };

export function locutorSettingsView(row: LiveRow, previous?: SettingsView): SettingsView {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(row, key);
  const config = row.cenario_config as { tela_promo_bg?: unknown } | null | undefined;
  return {
    // A column missing from the change (unchanged TOAST value) keeps the known value.
    tela_promo_bg: has("cenario_config") ? JSON.stringify(config?.tela_promo_bg ?? null) : previous?.tela_promo_bg ?? "null",
    weather: ["weather_city", "weather_lat", "weather_lon"].some(has) || !previous
      ? JSON.stringify([row.weather_city ?? null, row.weather_lat ?? null, row.weather_lon ?? null])
      : previous.weather,
  };
}

/** True when a user_settings change touches what the Locutor shows (always true without a baseline). */
export function locutorSettingsChanged(previous: SettingsView | undefined, next: SettingsView): boolean {
  return !previous || previous.tela_promo_bg !== next.tela_promo_bg || previous.weather !== next.weather;
}
