import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("deduplicates station reads, applies local times and keeps existing presentation metadata", async () => {
  vi.stubEnv("VITE_HOUSEMIX_GATEWAY_SCHEDULE_STATIONS", "radio-test");
  const { resolveHouseMixSchedule } = await import("./houseMixSchedule");
  const owner = "12345678-1234-1234-1234-123456789012";
  const row = {
    id: "34567890-1234-1234-1234-123456789012", nome: "Programa FM", horario_inicio: "08:00",
    horario_fim: "09:00", dias_semana: ["Segunda"], variavel: false, data_variavel: null,
  };
  const legacy = [{ ...row, horario_inicio: "07:00", capa: "/some-image.png" }];
  const fetchSchedule = vi.fn(async () => new Response(JSON.stringify({
    slug: "radio-test", userId: owner, programs: [row],
  })));
  vi.stubGlobal("fetch", fetchSchedule);
  const results = await Promise.all([
    resolveHouseMixSchedule("radio-test", owner, legacy),
    resolveHouseMixSchedule("radio-test", owner, legacy),
  ]);
  expect(fetchSchedule).toHaveBeenCalledTimes(1);
  expect(results[0][0]).toMatchObject({ horario_inicio: "08:00", capa: "/some-image.png" });
  expect(results[1]).toEqual(results[0]);
  expect(await resolveHouseMixSchedule("other-radio", owner, legacy)).toBe(legacy);
  expect(await resolveHouseMixSchedule("radio-test", row.id, legacy)).toBe(legacy);
});
