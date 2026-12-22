import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import LocalAudienceHistory from "@/components/LocalAudienceHistory";

vi.mock("@/integrations/supabase/client", () => ({ supabase: new Proxy({}, { get() { throw new Error("cloud must not be used"); } }) }));
const row = (id: string, created_at: string, programa: string | null, audio: number, video: number) => ({ id, version: 1, data: { created_at, programa, audio, video } });

describe("Plano A · histórico de audiência", () => {
  it("resume por programa, lista os mais recentes e nunca grava", async () => {
    const request: any = vi.fn(async (operation: string) => {
      if (operation === "commercial-list") return { canWrite: false, conflicts: 0, sourceCount: 3, rows: [
        row("a1", "2026-12-01T10:00:00Z", "Manhã", 10, 2), row("a2", "2026-12-02T10:00:00Z", "Manhã", 20, 4), row("a3", "2026-12-03T10:00:00Z", null, 5, 0)] };
      return null;
    });
    render(<LocalAudienceHistory request={request} />);
    await waitFor(() => expect(screen.getByLabelText("Audiência por programa")).toBeTruthy());
    const table = screen.getByLabelText("Audiência por programa");
    expect(table.textContent).toContain("Manhã");
    expect(table.textContent).toContain("Sem programa");
    expect(table.textContent).toContain("15"); // média de áudio da Manhã
    expect(screen.getByText(/3/, { selector: "strong" })).toBeTruthy();
    expect(request.mock.calls.some(([operation]: [string]) => operation === "commercial-save")).toBe(false);
    expect(request).toHaveBeenCalledWith("commercial-list", "audience-history");
  });
  it("avisa quando nada foi importado", async () => {
    const request: any = vi.fn(async (operation: string) => operation === "commercial-list" ? { canWrite: false, conflicts: 0, sourceCount: 0, rows: [] } : null);
    render(<LocalAudienceHistory request={request} />);
    await waitFor(() => expect(screen.getByText(/Nenhum registro de audiência importado/)).toBeTruthy());
  });
});
