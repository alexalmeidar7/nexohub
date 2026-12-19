import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithPassword: vi.fn(), resetPasswordForEmail: vi.fn() } },
}));
vi.mock("@/components/HouseMixBrandLogo", () => ({ default: () => null }));

import LoginScreen from "./LoginScreen";

const passwordInput = (container: HTMLElement) =>
  container.querySelector('input[name="password"]') as HTMLInputElement;

describe("LoginScreen — campo de senha vazio", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { cleanup(); localStorage.clear(); });

  it("o texto de exemplo da senha não imita uma senha mascarada", () => {
    const { container } = render(<LoginScreen />);
    const input = passwordInput(container);
    expect(input.value).toBe("");
    expect(input.placeholder).toBe("Digite sua senha");
    // Pontos, asteriscos ou bolinhas parecem uma senha já preenchida.
    expect(input.placeholder).not.toMatch(/^[\s•●∙·*.]+$/u);
  });

  it("com o e-mail lembrado e sem senha salva, a senha continua visivelmente vazia", () => {
    localStorage.setItem("nexohub_remembered_user", "operador@example.com");
    const { container } = render(<LoginScreen />);
    expect((container.querySelector('input[name="username"]') as HTMLInputElement).value).toBe("operador@example.com");
    const input = passwordInput(container);
    expect(input.value).toBe("");
    expect(input.placeholder).toBe("Digite sua senha");
  });
});
