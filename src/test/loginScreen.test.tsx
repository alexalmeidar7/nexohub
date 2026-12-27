import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, screen, waitFor, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";

const signIn = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithPassword: (...a: unknown[]) => signIn(...a), resetPasswordForEmail: vi.fn() } } }));
vi.mock("@/components/HouseMixBrandLogo", () => ({ default: () => null }));
import LoginScreen from "@/components/LoginScreen";

const original = window.houseMixDesktop;
function desktop(canPair: boolean) {
  Object.defineProperty(window, "houseMixDesktop", { configurable: true, value: {
    canPairWorkstation: vi.fn(async () => canPair), pairWorkstation: vi.fn(), canProvisionLocalServer: vi.fn(async () => true),
    provisionLocalServer: vi.fn(),
  } });
}
beforeEach(() => { signIn.mockReset(); localStorage.clear(); });
afterEach(() => { cleanup(); Object.defineProperty(window, "houseMixDesktop", { configurable: true, value: original }); });
async function submit() {
  fireEvent.change(document.querySelector('input[type="email"]') as HTMLInputElement, { target: { value: "titular@example.invalid" } });
  fireEvent.change(document.querySelector('input[type="password"]') as HTMLInputElement, { target: { value: "segredo-de-teste" } });
  fireEvent.keyDown(document.querySelector('input[type="password"]') as HTMLInputElement, { key: "Enter" });
}

const link = "Este é um segundo computador da rádio? Ligar ao principal";
describe("Tela de login do House Mix Desktop", () => {
  it("campos escuros com texto branco, também no preenchimento automático", () => {
    desktop(true);
    render(<LoginScreen />);
    const fields = [...document.querySelectorAll("input.login-input")] as HTMLInputElement[];
    expect(fields.length).toBeGreaterThanOrEqual(2);
    for (const field of fields) {
      expect(field.className).toContain("login-input-dark");
      expect(field.style.color).toBe("rgb(255, 255, 255)");
      expect(field.style.backgroundColor || field.style.background).toMatch(/14, 26, 51|#0e1a33/i);
    }
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toMatch(/login-input-dark[^{]*:-webkit-autofill[\s\S]*?-webkit-text-fill-color:\s*#ffffff/);
    expect(css).toMatch(/login-input-dark[^{]*::placeholder[\s\S]*?color:\s*#b8c4da/);
  });
  it("não oferece servidor local nem pareamento na tela de login", async () => {
    desktop(true);
    render(<LoginScreen />);
    await waitFor(() => expect((window.houseMixDesktop!.canPairWorkstation as any).mock.calls.length).toBe(1));
    expect(screen.queryByText(/Configurar este computador como servidor local/)).toBeNull();
    expect(screen.queryByText(/Parear computador secundário/)).toBeNull();
    expect(screen.queryByText(link)).toBeNull();
  });
  it("sem conexão com o servidor, em computador pareável, mostra o aviso com o link de pareamento", async () => {
    desktop(true);
    signIn.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<LoginScreen />);
    await waitFor(() => expect((window.houseMixDesktop!.canPairWorkstation as any).mock.calls.length).toBe(1));
    await submit();
    fireEvent.click(await screen.findByText(link));
    fireEvent.change(await screen.findByLabelText("Código do computador principal"), { target: { value: "HMS1.codigo" } });
    fireEvent.click(screen.getByText("Ligar ao computador principal"));
    await waitFor(() => expect(window.houseMixDesktop!.pairWorkstation).toHaveBeenCalledWith("HMS1.codigo"));
  });
  it("senha errada não mostra o link, e sem pareamento disponível também não", async () => {
    desktop(true);
    signIn.mockResolvedValue({ data: {}, error: { message: "Invalid login credentials", status: 400 } });
    render(<LoginScreen />);
    await waitFor(() => expect((window.houseMixDesktop!.canPairWorkstation as any).mock.calls.length).toBe(1));
    await submit();
    expect(await screen.findByText("E-mail ou senha incorretos.")).toBeTruthy();
    expect(screen.queryByText(link)).toBeNull();
    cleanup();
    desktop(false);
    signIn.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<LoginScreen />);
    await waitFor(() => expect((window.houseMixDesktop!.canPairWorkstation as any).mock.calls.length).toBe(1));
    await submit();
    await screen.findByText(/Não foi possível concluir a conexão/);
    expect(screen.queryByText(link)).toBeNull();
  });
});
