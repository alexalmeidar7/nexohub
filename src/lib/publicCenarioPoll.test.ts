import { afterEach, expect, it, vi } from "vitest";
import { publicCenarioDelay, startPublicCenarioPoll } from "./publicCenarioPoll";

const setHidden = (value: boolean) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
  document.dispatchEvent(new Event("visibilitychange"));
};
afterEach(() => { vi.useRealTimers(); setHidden(false); });

it("consulta a cada 10 s depois da resposta anterior, sem sobreposição", async () => {
  vi.useFakeTimers();
  const run = vi.fn(async () => true);
  const stop = startPublicCenarioPoll(run);
  await vi.advanceTimersByTimeAsync(0);
  expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(9_999);
  expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(2);
  stop();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(run).toHaveBeenCalledTimes(2);
});

it("pausa com a aba oculta e atualiza na hora ao voltar", async () => {
  vi.useFakeTimers();
  const run = vi.fn(async () => true);
  const stop = startPublicCenarioPoll(run);
  await vi.advanceTimersByTimeAsync(0);
  setHidden(true);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(run).toHaveBeenCalledTimes(1);
  setHidden(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(run).toHaveBeenCalledTimes(2);
  stop();
});

it("recua em erro (20 s, 40 s, até 60 s) e volta a 10 s no sucesso", async () => {
  expect(publicCenarioDelay(0)).toBe(10_000);
  expect(publicCenarioDelay(1, () => 0)).toBe(20_000);
  expect(publicCenarioDelay(2, () => 0)).toBe(40_000);
  expect(publicCenarioDelay(6, () => 0)).toBe(60_000);
  vi.useFakeTimers();
  const results = [false, false, true, true];
  const run = vi.fn(async () => results.shift() ?? true);
  vi.spyOn(Math, "random").mockReturnValue(0);
  const stop = startPublicCenarioPoll(run);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(run).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(40_000);
  expect(run).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(run).toHaveBeenCalledTimes(4);
  stop();
  vi.restoreAllMocks();
});
