import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import LocalOnlineOnlyModule from "@/components/LocalOnlineOnlyModule";

vi.mock("@/integrations/supabase/client", () => ({ supabase: new Proxy({}, { get() { throw new Error("cloud must not be used"); } }) }));

describe("Plano A · módulo que depende da nuvem", () => {
  it("explica a indisponibilidade sem tocar a rede", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<LocalOnlineOnlyModule title="Redes sociais" reason="Depende da nuvem." items={["Agendar publicações"]} />);
    expect(screen.getByRole("status", { name: "Redes sociais" })).toBeTruthy();
    expect(screen.getByText(/indisponível no Plano A/)).toBeTruthy();
    expect(screen.getByText("Agendar publicações")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
