import { describe, expect, it } from "vitest";
import { FLOOR, masterLevels, meterPlace, moveLine, restLine, toDb } from "./masterMeter";
describe("master meter", () => {
  it("reads the master, never an input or another bus", () => {
    const xml = '<vmix><inputs><input number="1" meterF1="0.9" meterF2="0.9"/></inputs><audio><master volume="100" muted="False" meterF1="0.1" meterF2="0.5" headphonesVolume="74"/><busA meterF1="1" meterF2="1"/></audio></vmix>';
    const levels = masterLevels(xml)!; expect(levels[0]).toBeCloseTo(-20); expect(levels[1]).toBeCloseTo(-6.02, 1);
    expect(masterLevels('<vmix><inputs><input meterF1="0.9" meterF2="0.9"/></inputs></vmix>')).toBeNull(); expect(masterLevels('<audio><master volume="1"/></audio>')).toBeNull();
    expect(masterLevels('<audio><master meterF1="0,1" meterF2="0"/></audio>')![1]).toBe(FLOOR);
  });
  it("places the levels in the scale", () => { expect([0, -20, -60, -90, 3].map(meterPlace)).toEqual([0, .53, 1, 1, 0]); expect(meterPlace(-7.5)).toBeCloseTo(.2); expect(toDb(4)).toBe(0); });
  it("goes up at once, falls slowly and keeps the peak for a while", () => {
    let line = moveLine(restLine(), -6, 1000, .016); expect(line).toEqual({ shown: -6, peak: -6, peakAt: 1000 });
    line = moveLine(line, -40, 1100, .1); expect(line.shown).toBeCloseTo(-9.4); expect(line.peak).toBe(-6);
    line = moveLine(line, -40, 2300, .1); expect(line.peak).toBeCloseTo(-8.2);
  });
});
