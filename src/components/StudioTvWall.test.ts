import { describe, expect, it } from "vitest";
import { wallArtFit, wallArtSize } from "./StudioTvWall";

describe("parede de TVs", () => {
  it("diz o tamanho certo da arte", () => {
    expect(wallArtSize(4, 1)).toEqual({ width: 7680, height: 1080 });
    expect(wallArtSize(2, 2)).toEqual({ width: 3840, height: 2160 });
  });
  it("nunca estica a arte", () => {
    expect(wallArtFit(4, 1, { width: 7680, height: 1080 })).toEqual({ x: 1, y: 1, fits: true });
    for (const [cols, rows, width, height] of [[4, 1, 1920, 1080], [1, 1, 3840, 1080], [2, 1, 1080, 1920]]) {
      const { x, y, fits } = wallArtFit(cols, rows, { width, height });
      expect(fits).toBe(false);
      expect((cols * 16 * x) / (rows * 9 * y)).toBeCloseTo(width / height, 5);
      expect(Math.max(x, y)).toBe(1);
    }
  });
});
