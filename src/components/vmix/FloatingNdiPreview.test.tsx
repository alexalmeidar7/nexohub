import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FloatingNdiPreview from "./FloatingNdiPreview";

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.setItem("housemix:ndi-preview-network-source:v1", "VMIX (Saída 1)");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, sources: [] }))));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

it("reconecta sozinho na última fonte de vídeo", async () => {
  const { container } = render(<FloatingNdiPreview inputs={[]} baseUrl=""/>);
  const image = () => container.querySelector("img");
  for (let n = 0; n < 3; n++) {
    const before = image()!.src;
    fireEvent.error(image()!);
    expect(screen.getByText("Conectando ao vídeo...")).toBeTruthy();
    expect(screen.queryByText("Reconectar")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(image()!.src).not.toBe(before);
    expect(image()!.src).toContain(encodeURIComponent("VMIX (Saída 1)"));
  }
  fireEvent.load(image()!);
  expect(screen.queryByText("Conectando ao vídeo...")).toBeNull();
  const steady = image()!.src;
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(image()!.src).toBe(steady);
});
