import { describe, expect, it } from "vitest";
import { clock, length, mark, newCut, problem, short, total, validCuts, windowAt } from "./videoEditor";
describe("video editor", () => {
  it("writes the times", () => { expect(clock(1421)).toBe("00:23:41"); expect(clock(61.26, true)).toBe("00:01:01,3"); expect(length(75)).toBe("1min15"); expect(length(54)).toBe("54s"); expect(short(3760)).toBe("1:02:40"); });
  it("marks the beginning and the end without turning the cut over", () => {
    const cut = newCut(10, 100, 1); expect([cut.start, cut.end]).toEqual([10, 40]);
    expect(mark(cut, "start", 20, 100)).toMatchObject({ start: 20, end: 40 }); expect(mark(cut, "start", 50, 100)).toMatchObject({ start: 50, end: 80 }); expect(mark(cut, "end", 5, 100)).toMatchObject({ start: 0, end: 5 });
    expect(mark(cut, "end", 500, 100).end).toBe(100); expect(newCut(99.9, 100, 1).end).toBe(100); expect(mark(cut, "start", 100, 100).start).toBe(99.5);
  });
  it("keeps only good drafts and counts the videos", () => { const cut = { ...newCut(0, 60, 1), formats: ["9:16", "16:9"] as ("9:16" | "16:9")[] }; expect(validCuts([cut, { id: 1 }, null])).toEqual([cut]); expect(validCuts("x")).toEqual([]); expect(total([cut, cut])).toBe(4); });
  it("follows the needle", () => { expect(windowAt(30, 0, 120, 3600)).toBe(0); expect(windowAt(119, 0, 120, 3600)).toBe(83); expect(windowAt(3599, 0, 120, 3600)).toBe(3480); expect(windowAt(10, 0, 120, 60)).toBe(0); });
  it("explains the problems", () => { expect(problem(new Error("Error invoking remote method 'x': Error: copy_private"))).toMatch(/privado/); expect(problem("offline")).toMatch(/internet/); expect(problem(new Error("invalid_channel"))).toMatch(/canal/); });
});
