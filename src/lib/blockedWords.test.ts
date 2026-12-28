import { expect, it } from "vitest";
import { blockedWordMatches } from "./blockedWords";
it("blocks whole words, with plural and numbers", () => {
  for (const text of ["RAMP 01", "a ramp", "RAMP01", "RAMPS", "x_ramp_y"]) expect(blockedWordMatches("RAMP", text)).toBe(true);
  for (const text of ["TRAMPOLIM", "RAMPA", ""]) expect(blockedWordMatches("ramp", text)).toBe(false);
  expect(blockedWordMatches("VH", "VH PROMOÇÃO")).toBe(true); expect(blockedWordMatches("avião", "O AVIÃO")).toBe(true); expect(blockedWordMatches("a+b", "a+b")).toBe(true);
});
