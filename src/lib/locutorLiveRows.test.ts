import { describe, expect, it } from "vitest";
import { applyRowChange, byColumnNullsLast, locutorSettingsChanged, locutorSettingsView, ownerFilter, type LiveRow } from "./locutorLiveRows";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
type Row = LiveRow & { id: string; user_id: string; nome?: string; ativo?: boolean; data_inicio?: string | null };
const mine = (row: Row) => row.user_id === A;

describe("ownerFilter", () => {
  it("scopes to one owner or to owner and master", () => {
    expect(ownerFilter([A])).toBe(`user_id=eq.${A}`);
    expect(ownerFilter([B, A, A])).toBe(`user_id=in.(${A},${B})`);
  });
  it("refuses unknown or malformed owners", () => {
    expect(ownerFilter([])).toBeNull();
    expect(ownerFilter(["x,user_id=neq.0"])).toBeNull();
  });
});

describe("applyRowChange", () => {
  const rows: Row[] = [{ id: "1", user_id: A, nome: "um", data_inicio: "2026-01-02" }];
  it("inserts, merges updates over known columns and keeps order", () => {
    const inserted = applyRowChange(rows, { eventType: "INSERT", new: { id: "2", user_id: A, nome: "dois", data_inicio: "2026-01-01" } }, mine, byColumnNullsLast("data_inicio"));
    expect(inserted.map(r => r.id)).toEqual(["2", "1"]);
    const updated = applyRowChange(inserted, { eventType: "UPDATE", new: { id: "1", user_id: A, nome: "UM" } }, mine);
    expect(updated.find(r => r.id === "1")).toEqual({ id: "1", user_id: A, nome: "UM", data_inicio: "2026-01-02" });
    expect(rows).toHaveLength(1);
  });
  it("drops rows that stop being accepted and deletes by primary key", () => {
    const inactive = applyRowChange(rows, { eventType: "UPDATE", new: { id: "1", user_id: A, ativo: false } }, r => mine(r) && r.ativo !== false);
    expect(inactive).toEqual([]);
    expect(applyRowChange(rows, { eventType: "DELETE", old: { id: "1" } }, mine)).toEqual([]);
  });
  it("ignores other stations and unknown deletes without a new array", () => {
    expect(applyRowChange(rows, { eventType: "INSERT", new: { id: "9", user_id: B } }, mine)).toBe(rows);
    expect(applyRowChange(rows, { eventType: "DELETE", old: { id: "9" } }, mine)).toBe(rows);
    expect(applyRowChange(rows, { eventType: "UPDATE", new: null }, mine)).toBe(rows);
  });
});

describe("byColumnNullsLast", () => {
  it("puts empty values last", () => {
    const list: Row[] = [{ id: "a", user_id: A, data_inicio: null }, { id: "b", user_id: A, data_inicio: "2026-02-01" }, { id: "c", user_id: A, data_inicio: "2026-01-01" }];
    expect(list.sort(byColumnNullsLast<Row>("data_inicio")).map(r => r.id)).toEqual(["c", "b", "a"]);
  });
});

describe("locutorSettings", () => {
  const base = locutorSettingsView({ user_id: A, cenario_config: { tela_promo_bg: { color: "red" }, other: 1 }, weather_city: "Goiânia", weather_lat: -16, weather_lon: -49 });
  it("ignores user_settings changes the Locutor does not show (each track change)", () => {
    const track = locutorSettingsView({ user_id: A, dashboard_items: { music_current_title: "X" }, cenario_config: { tela_promo_bg: { color: "red" }, other: 2 }, weather_city: "Goiânia", weather_lat: -16, weather_lon: -49 }, base);
    expect(locutorSettingsChanged(base, track)).toBe(false);
  });
  it("keeps the known value of a column the change omits", () => {
    const withoutConfig = locutorSettingsView({ user_id: A, weather_city: "Goiânia", weather_lat: -16, weather_lon: -49 }, base);
    expect(locutorSettingsChanged(base, withoutConfig)).toBe(false);
  });
  it("detects the promo background and weather changes", () => {
    expect(locutorSettingsChanged(base, locutorSettingsView({ cenario_config: { tela_promo_bg: { color: "blue" } } }, base))).toBe(true);
    expect(locutorSettingsChanged(base, locutorSettingsView({ weather_city: "Anápolis", weather_lat: -16, weather_lon: -49 }, base))).toBe(true);
    expect(locutorSettingsChanged(undefined, base)).toBe(true);
  });
});
