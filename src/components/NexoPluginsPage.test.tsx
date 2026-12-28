import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import NexoPluginsPage from "./NexoPluginsPage";
const release = (version: string) => ({ tag_name: "v" + version, published_at: "2026-12-28T19:54:32Z", draft: false, prerelease: false, body: "", assets: ["House-Mix-Desktop-", "House-Mix-Locutor-Standalone-"].map(name => ({ name: `${name}${version}-Setup.exe`, size: 10, browser_download_url: `https://github.com/alexalmeidar7/nexohub/releases/download/v${version}/${name}${version}-Setup.exe` })) });
let status: (value: unknown) => void, installUpdate: ReturnType<typeof vi.fn>;
(AbortSignal as unknown as { timeout: unknown }).timeout ??= () => new AbortController().signal;
beforeEach(() => { installUpdate = vi.fn(async () => true);
  (window as unknown as { houseMixDesktop: unknown }).houseMixDesktop = { versions: async () => ({ current: "1.0.134", kept: [{ version: "1.0.134", size: 1, savedAt: "2026-12-28T10:00:00Z" }], paused: false }), getUpdateStatus: async () => ({ status: "idle" }), onUpdateStatus: (f: typeof status) => { status = f; return () => {}; }, installUpdate }; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); delete (window as unknown as { houseMixDesktop?: unknown }).houseMixDesktop; });
it("shows the new version first, and what is installed below", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => [release("1.0.135"), release("1.0.134")] }))); render(<NexoPluginsPage/>);
  expect(await screen.findByText("Versão nova. Neste computador está a 1.0.134.")).toBeTruthy(); expect(screen.getAllByText("1.0.135")).toHaveLength(2); expect(screen.getByText("Instalada neste computador")).toBeTruthy(); expect(screen.queryByText("Voltar para esta")).toBeNull();
  expect(screen.queryByText("Atualizar agora")).toBeNull(); act(() => status({ status: "available", version: "1.0.135" })); fireEvent.click(await screen.findByText("Atualizar agora")); expect(installUpdate).toHaveBeenCalled();
  act(() => status({ status: "downloading", version: "1.0.135", percent: 40 })); expect(screen.getByText("Baixando 40%")).toBeTruthy();
});
it("without GitHub, the program's own search is enough; and GitHub is asked again", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true }); const fetch = vi.fn(async () => { throw new Error("x"); }); vi.stubGlobal("fetch", fetch); render(<NexoPluginsPage/>);
  await screen.findByText("Instalada neste computador."); act(() => status({ status: "available", version: "1.0.135" })); expect(await screen.findByText("Versão nova. Neste computador está a 1.0.134.")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(61_000); }); await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
});
