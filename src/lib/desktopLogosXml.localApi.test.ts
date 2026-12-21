// Contract between the renderer's logos.xml (normal mode, cloud data) and the
// local API's logos.xml (local workspace mode, local data): same program, same
// eligible logos in the same order, same XML for the same logo.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { BLANK_LOGO_URL, eligibleLocalLogos, type LogoSnapshot } from "./desktopLogosXml";
import { logosXml } from "../../supabase/functions/_shared/sponsorRotation";
import { eligibleLogos, LOGO_ROTATION_MS, renderLogosXml } from "../../infra/offline-first/api/logos-xml.mjs";

const owner = "station";
const hash = (n: number) => String(n).repeat(64).slice(0, 64);
const media = (n: number) => `/__housemix_program_media/${hash(n)}`;
const programs = [
  { id: "super", user_id: owner, nome: "Super Play & Cia", ativo: true, estudio: "Estúdio FM", dias_semana: ["Sexta"], horario_inicio: "12:00:00", horario_fim: "15:00:00" },
  { id: "late", user_id: owner, nome: "Madrugada", ativo: true, estudio: "FM", dias_semana: ["Sexta"], horario_inicio: "23:00:00", horario_fim: "02:00:00" },
  { id: "special", user_id: owner, nome: "Especial", ativo: true, estudio: "FM", dias_semana: [], horario_inicio: "13:00:00", horario_fim: "14:00:00", variavel: true, data_variavel: "2026-12-04" },
  { id: "podcast", user_id: owner, nome: "Podcast", ativo: true, estudio: "Podcast FM", dias_semana: ["Sexta"], horario_inicio: "00:00:00", horario_fim: "23:59:00" },
];
const logo = (id: string, n: number, patch: Partial<LogoSnapshot["logos"][number]> = {}) => ({
  id, user_id: owner, nome: id, logo_url: media(n), programa_id: "super", data_final: "2026-12-04",
  created_at: "2026-01-0" + n, ativo: true, excluido: false, ...patch,
});
const logos = [logo("HONDA", 2), logo("B", 1), logo("C", 3, { created_at: "2026-01-01" }), logo("expired", 4, { data_final: "2026-12-03" }),
  logo("removed", 5, { excluido: true }), logo("inactive", 6, { ativo: false }), logo("late", 7, { programa_id: "late" }),
  logo("special", 8, { programa_id: "special" })];
const available = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(hash));
const snapshot = { programs, logos } as unknown as LogoSnapshot;
const moments = ["2026-12-04T15:30:00Z", "2026-12-04T16:30:00Z", "2026-12-05T04:30:00Z", "2026-12-05T06:00:00Z", "2026-12-04T03:00:00Z"].map(Date.parse);

describe("logos.xml from the local API", () => {
  it("selects the same program and logos as the renderer", () => {
    for (const time of moments) {
      const renderer = eligibleLocalLogos(snapshot, owner, time);
      const local = eligibleLogos({ programs, logos, available }, new Date(time));
      expect(local.program?.id ?? null).toBe(renderer.program?.id ?? null);
      expect(local.logos.map(row => row.id)).toEqual(renderer.logos.map(row => row.id));
    }
    expect(eligibleLogos({ programs, logos, available }, new Date(moments[0])).logos.map(row => row.id)).toEqual(["B", "C", "HONDA"]);
  });

  it("writes the renderer's XML, with the publisher reference in place of the cached file", () => {
    const now = new Date(moments[0]);
    const { program, logos: ready } = eligibleLocalLogos(snapshot, owner, now.getTime());
    const chosen = ready[Math.floor(now.getTime() / LOGO_ROTATION_MS) % ready.length];
    const scheduled = { ...program!, estudio: program!.estudio || null, dias_semana: program!.dias_semana || null };
    const reference = "/v1/programs/media/" + chosen.logo_url!.split("/").pop();
    expect(renderLogosXml({ programs, logos, available }, now)).toBe(logosXml(scheduled, chosen, reference, now));
  });

  it("gives every logo seven seconds in turn and leaves out logos without local media", () => {
    const start = Math.ceil(moments[0] / LOGO_ROTATION_MS) * LOGO_ROTATION_MS;
    const shown = [0, 1, 2, 3].map(i => /<nome>([^<]*)<\/nome>\s*<logo_url>/.exec(renderLogosXml({ programs, logos, available }, new Date(start + i * LOGO_ROTATION_MS)))![1]);
    expect(new Set(shown.slice(0, 3))).toEqual(new Set(["B", "C", "HONDA"]));
    expect(shown[3]).toBe(shown[0]);
    const onlyOne = renderLogosXml({ programs, logos, available: new Set([hash(2)]) }, new Date(start));
    expect(onlyOne).toContain("<nome>HONDA</nome>");
    // Remote logos are not used: the renderer accepts local PNG files only.
    const remote = renderLogosXml({ programs, logos: [logo("remote", 9, { logo_url: "https://cdn.invalid/r.png" })], available }, new Date(start));
    expect(remote).toContain("<nome></nome>");
    expect(remote).toContain("imgblanck.png");
  });

  it("lets the desktop publisher replace the same blank image the renderer uses", () => {
    const publisher = createRequire(import.meta.url)("../../desktop/studio-feed-publisher.cjs");
    expect(publisher.BLANK_LOGO_URL).toBe(BLANK_LOGO_URL);
  });
});
