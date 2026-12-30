import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, screen, waitFor, cleanup } from "@testing-library/react";

const signIn = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithPassword: (...a: unknown[]) => signIn(...a), resetPasswordForEmail: vi.fn() } } }));
vi.mock("@/components/HouseMixBrandLogo", () => ({ default: () => null }));
import LoginScreen from "@/components/LoginScreen";

const original = window.houseMixDesktop;
let account: ReturnType<typeof vi.fn>;
function desktop(handler: (op: string, args?: Record<string, unknown>) => unknown, keyCheck = true) {
  account = vi.fn(async (op: string, args?: Record<string, unknown>) => op === "status"
    ? { available: true, keyCheck, signedIn: false, email: "station@example.invalid", local: true }
    : handler(op, args));
  Object.defineProperty(window, "houseMixDesktop", { configurable: true, value: {
    canPairWorkstation: vi.fn(async () => false), stationActivation: vi.fn(), localAccount: account,
  } });
}
beforeEach(() => { signIn.mockReset(); localStorage.clear(); vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 }))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Object.defineProperty(window, "houseMixDesktop", { configurable: true, value: original }); });
const password = () => document.querySelector('input[name="password"]') as HTMLInputElement;

describe("Login único do modo local", () => {
  it("Entrar usa a senha local, com o e-mail da rádio já preenchido, e nunca a nuvem", async () => {
    const onLocal = vi.fn();
    desktop(() => ({ ok: true }));
    render(<LoginScreen onLocalSignIn={onLocal} />);
    await waitFor(() => expect((document.querySelector('input[type="email"]') as HTMLInputElement).value).toBe("station@example.invalid"));
    expect(screen.getByText("Senha da rádio")).toBeTruthy();
    expect(screen.queryByText("Lembrar e-mail e senha")).toBeNull();
    expect(screen.queryByText("O servidor do House Mix não está respondendo.")).toBeNull();
    fireEvent.change(password(), { target: { value: "  senha com espaços  " } });
    fireEvent.keyDown(password(), { key: "Enter" });
    await waitFor(() => expect(onLocal).toHaveBeenCalled());
    expect(account).toHaveBeenCalledWith("sign-in", { email: "station@example.invalid", password: "  senha com espaços  ", remember: true });
    expect(signIn).not.toHaveBeenCalled();
  });
  it("senha errada e bloqueio de 5 minutos têm mensagens próprias, sem texto técnico", async () => {
    let locked = false;
    desktop(() => { throw new Error(`Error invoking remote method 'housemix:local-account': Error: ${locked ? "local-login-locked" : "local-login"}`); });
    render(<LoginScreen onLocalSignIn={vi.fn()} />);
    await screen.findByText("Senha da rádio");
    fireEvent.change(password(), { target: { value: "senha errada 1" } });
    fireEvent.keyDown(password(), { key: "Enter" });
    expect(await screen.findByText("E-mail ou senha local incorretos.")).toBeTruthy();
    locked = true;
    fireEvent.change(password(), { target: { value: "senha errada 1" } });
    fireEvent.keyDown(password(), { key: "Enter" });
    expect(await screen.findByText("Muitas tentativas com a senha errada. Aguarde 5 minutos e tente de novo.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/invalid_credentials|local-login|Error/);
  });
  it("Esqueci a senha local pede a chave do pacote e troca só a senha", async () => {
    desktop(op => op === "reset-password" ? { ok: true } : null);
    render(<LoginScreen onLocalSignIn={vi.fn()} />);
    fireEvent.click(await screen.findByText("Esqueci a senha local"));
    fireEvent.change(screen.getByLabelText("Chave do pacote"), { target: { value: "ABCD-EFGH" } });
    fireEvent.change(screen.getByLabelText("Nova senha local"), { target: { value: "Nova senha 2026" } });
    fireEvent.change(screen.getByLabelText("Repita a nova senha"), { target: { value: "Outra senha 2026" } });
    fireEvent.click(screen.getByText("Trocar a senha"));
    expect(await screen.findByText("As duas senhas não são iguais.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Repita a nova senha"), { target: { value: "Nova senha 2026" } });
    fireEvent.click(screen.getByText("Trocar a senha"));
    expect(await screen.findByText("Senha da rádio trocada. Entre com a nova senha.")).toBeTruthy();
    expect(account).toHaveBeenCalledWith("reset-password", { key: "ABCD-EFGH", password: "Nova senha 2026" });
  });
  it("sem a chave guardada (carga feita na 1.0.118), pede o arquivo do pacote antes", async () => {
    desktop(op => op === "package-choose" ? { file: "pacote.hmpkg" } : { ok: true }, false);
    render(<LoginScreen onLocalSignIn={vi.fn()} />);
    fireEvent.click(await screen.findByText("Esqueci a senha local"));
    fireEvent.change(screen.getByLabelText("Chave do pacote"), { target: { value: "ABCD" } });
    fireEvent.change(screen.getByLabelText("Nova senha local"), { target: { value: "Nova senha 2026" } });
    fireEvent.change(screen.getByLabelText("Repita a nova senha"), { target: { value: "Nova senha 2026" } });
    fireEvent.click(screen.getByText("Trocar a senha"));
    expect(await screen.findByText("Escolha o pacote desta rádio.")).toBeTruthy();
    fireEvent.click(screen.getByText("Escolher o pacote"));
    expect(await screen.findByText("pacote.hmpkg")).toBeTruthy();
    fireEvent.click(screen.getByText("Trocar a senha"));
    expect(await screen.findByText("Senha da rádio trocada. Entre com a nova senha.")).toBeTruthy();
  });
});
