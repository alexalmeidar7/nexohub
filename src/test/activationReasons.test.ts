import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { activationReasons } from "@/components/StationActivation";

// Every code the activation can put on the screen comes from these two lists: the codes the
// desktop keeps (anything else becomes "worker") and the codes the worker passes through.
const root = path.resolve(__dirname, "../..");
const desktop = fs.readFileSync(path.join(root, "desktop/station-activation.cjs"), "utf8");
const worker = fs.readFileSync(path.join(root, "infra/offline-first/api/scripts/activate-worker.mjs"), "utf8");
const kept = /const reason=\/\^\(([a-z|-]+)\)\$\//.exec(desktop)?.[1].split("|") ?? [];
const passed = /const safe=\[([^\]]+)\]/.exec(worker)?.[1].match(/"([a-z-]+)"/g)?.map(code => code.slice(1, -1)) ?? [];

describe("activation error messages", () => {
  it("finds both code lists", () => {
    expect(kept.length).toBeGreaterThan(20);
    expect(passed.length).toBeGreaterThan(10);
  });
  it("has its own message for every error code (none falls into the generic text)", () => {
    const missing = [...new Set([...kept, ...passed, "worker"])].filter(code => !activationReasons[code]?.trim());
    expect(missing).toEqual([]);
  });
  it("every code the worker passes through is kept by the desktop", () => {
    expect(passed.filter(code => !kept.includes(code))).toEqual([]);
  });
  it("names a station without programs and the two codes that used to be generic", () => {
    expect(activationReasons.programs).toBe("Esta rádio ainda não tem programação cadastrada. Cadastre os programas e tente de novo.");
    expect(activationReasons.settings).toBeTruthy();
    expect(activationReasons.partial).toBeTruthy();
  });
});
