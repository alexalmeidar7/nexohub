import { act, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

// Disposable in-memory client: records reads and realtime registrations. No network.
const h = vi.hoisted(() => {
  type Listener = { type: string; filter: { event: string; table: string; filter?: string }; cb: (payload: unknown) => void };
  const reads: string[] = [];
  const rows: Record<string, Record<string, unknown>[]> = {};
  const channels: { name: string; listeners: Listener[]; removed?: boolean }[] = [];
  const builder = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "ilike", "order", "limit", "gte", "lte", "neq", "is", "not", "or", "range", "filter", "match", "contains", "insert", "update", "upsert", "delete"]) q[m] = () => q;
    q.maybeSingle = () => Promise.resolve({ data: (rows[table] || [])[0] ?? null, error: null });
    q.single = q.maybeSingle;
    q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve({ data: rows[table] || [], error: null }).then(ok, ko);
    return q;
  };
  const supabase = {
    from: (table: string) => { reads.push(table); return builder(table); },
    rpc: () => Promise.resolve({ data: null, error: null }),
    functions: { invoke: (name: string) => { reads.push("fn:" + name); return Promise.resolve({ data: null, error: null }); } },
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: "11111111-1111-4111-8111-111111111111" } } }),
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    channel: (name: string) => {
      const ch = {
        name, listeners: [] as Listener[], removed: false,
        on(type: string, filter: Listener["filter"], cb: Listener["cb"]) { ch.listeners.push({ type, filter, cb }); return ch; },
        subscribe(cb?: (status: string) => void) { cb?.("SUBSCRIBED"); return ch; },
        send: () => Promise.resolve("ok"), track: () => Promise.resolve("ok"), untrack: () => Promise.resolve("ok"), presenceState: () => ({}),
      };
      channels.push(ch);
      return ch;
    },
    removeChannel: (ch: { removed?: boolean }) => { ch.removed = true; return Promise.resolve("ok"); },
    removeAllChannels: () => Promise.resolve([]),
  };
  return { reads, rows, channels, supabase };
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: h.supabase }));
// Stable like the real hook: the same user object on every render.
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111", email: "locutor@teste.invalid" }, loading: false }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/empresaConfigService", () => ({ getEmpresaConfig: () => Promise.resolve({ nome: "Rádio Teste" }) }));
vi.mock("@/components/ApresentadorForm", () => ({ getApresentadores: () => Promise.resolve([]) }));

import PromocoesKiosk from "./Promocoes";

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  class Observer { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
  g.ResizeObserver ??= Observer;
  g.IntersectionObserver ??= Observer;
  window.HTMLElement.prototype.scrollTo ??= () => {};
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.HTMLMediaElement.prototype.pause = () => {};
});
afterEach(() => { vi.clearAllMocks(); });

const live = () => h.channels.find(c => c.name.startsWith("locutor-live-") && !c.removed);
const fire = (table: string, event: string, payload: Record<string, unknown>) => {
  const listener = live()!.listeners.find(l => l.filter.table === table && l.filter.event === event);
  expect(listener, `${table} ${event}`).toBeTruthy();
  act(() => { listener!.cb({ eventType: event, schema: "public", table, ...payload }); });
};
const count = (table: string) => h.reads.filter(t => t === table).length;
const cachedPromos = () => JSON.parse(localStorage.getItem(`nexohub_promocoes_${OWNER}`) || "[]") as { id: string; nome: string }[];
const settle = () => new Promise(resolve => setTimeout(resolve, 450));

describe("Locutor realtime", () => {
  it("listens only to this station and patches the changed row without reloading the page", async () => {
    h.rows.promocoes = [{ id: "p1", user_id: OWNER, nome: "Promo Um", data_inicio: "2026-01-01" }];
    h.rows.testemunhais = [];
    h.rows.programas = [];
    h.rows.user_settings = [{ user_id: OWNER, cenario_config: { tela_promo_bg: { color: "red" } }, weather_city: "Goiânia", weather_lat: -16, weather_lon: -49 }];
    render(<MemoryRouter initialEntries={["/locutor"]}><Routes><Route path="/locutor" element={<PromocoesKiosk />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(live()).toBeTruthy());
    await waitFor(() => expect(cachedPromos().map(p => p.id)).toEqual(["p1"]));

    const postgres = live()!.listeners.filter(l => l.type === "postgres_changes");
    expect(new Set(postgres.map(l => l.filter.table))).toEqual(new Set(["promocoes", "testemunhais", "programas", "logos_patrocinadores", "user_settings"]));
    for (const l of postgres) {
      if (l.filter.event === "DELETE") expect(l.filter.filter).toBeUndefined();
      else expect(l.filter.filter).toBe(`user_id=eq.${OWNER}`);
    }
    // No channel anywhere on the page listens to these tables without a station filter.
    for (const ch of h.channels.filter(c => !c.removed)) for (const l of ch.listeners)
      if (l.type === "postgres_changes" && l.filter.event !== "DELETE" && ["promocoes", "testemunhais", "programas", "logos_patrocinadores", "user_settings"].includes(l.filter.table))
        expect(l.filter.filter, `${ch.name} ${l.filter.table}`).toBeTruthy();

    await settle();
    const before = { promocoes: count("promocoes"), programas: count("programas"), testemunhais: count("testemunhais"), user_settings: count("user_settings"), logos: count("logos_patrocinadores") };

    // A track change rewrites user_settings: nothing the Locutor shows changed, so no read at all.
    fire("user_settings", "UPDATE", { new: { user_id: OWNER, dashboard_items: { music_current_title: "Nova faixa" }, weather_city: "Goiânia", weather_lat: -16, weather_lon: -49 } });
    // One promotion changes: that row is patched, nothing is re-read.
    fire("promocoes", "UPDATE", { new: { id: "p1", user_id: OWNER, nome: "Promo Alterada" } });
    fire("promocoes", "INSERT", { new: { id: "p0", user_id: OWNER, nome: "Promo Antes", data_inicio: "2025-12-31" } });
    // A delete for a row this page never had is ignored.
    fire("promocoes", "DELETE", { old: { id: "of-another-station" } });
    await settle();
    expect(cachedPromos().map(p => [p.id, p.nome])).toEqual([["p0", "Promo Antes"], ["p1", "Promo Alterada"]]);
    expect({ promocoes: count("promocoes"), programas: count("programas"), testemunhais: count("testemunhais"), user_settings: count("user_settings") })
      .toEqual({ promocoes: before.promocoes, programas: before.programas, testemunhais: before.testemunhais, user_settings: before.user_settings });

    fire("promocoes", "DELETE", { old: { id: "p0" } });
    await settle();
    expect(cachedPromos().map(p => p.id)).toEqual(["p1"]);

    // A logo change refreshes only the logo list.
    fire("logos_patrocinadores", "UPDATE", { new: { id: "l1", user_id: OWNER } });
    await waitFor(() => expect(count("logos_patrocinadores"), "logo reads").toBe(before.logos + 1));
    expect(count("promocoes")).toBe(before.promocoes);

    // A real Locutor setting change (promo background) re-reads once, coalesced.
    fire("user_settings", "UPDATE", { new: { user_id: OWNER, cenario_config: { tela_promo_bg: { color: "blue" } } } });
    fire("user_settings", "UPDATE", { new: { user_id: OWNER, cenario_config: { tela_promo_bg: { color: "green" } } } });
    await waitFor(() => expect(count("promocoes"), "reload after setting").toBe(before.promocoes + 1));
    await settle();
    expect(count("promocoes")).toBe(before.promocoes + 1);
  }, 30_000);

  it("filters by owner and master for a sub-user", async () => {
    h.channels.length = 0;
    h.rows.profiles = [{ parent_user_id: OTHER }];
    render(<MemoryRouter initialEntries={["/locutor"]}><Routes><Route path="/locutor" element={<PromocoesKiosk />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(live()).toBeTruthy());
    const filters = new Set(live()!.listeners.filter(l => l.filter.event !== "DELETE").map(l => l.filter.filter));
    expect([...filters]).toEqual([`user_id=in.(${[OWNER, OTHER].sort().join(",")})`]);
    h.rows.profiles = [];
  }, 30_000);
});
