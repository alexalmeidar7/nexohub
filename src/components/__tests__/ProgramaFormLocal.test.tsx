import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ProgramaForm from "../ProgramaForm";

const { cloudQuery } = vi.hoisted(() => ({
  cloudQuery: vi.fn(() => { throw new Error("Supabase bloqueado no teste"); }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: cloudQuery } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, session: null }) }));
vi.mock("../ApresentadorForm", () => ({ getApresentadores: cloudQuery }));

it("carrega o formulário real e aplica atualizações locais mesmo com a consulta à nuvem bloqueada", async () => {
  const id = "1f089e2d-265e-4fa6-816c-b84c5cec7557";
  const data = {
    nome: "Programa sintético", estudio: "FM", horario_inicio: "08:00",
    horario_fim: "09:00", dias_semana: ["Segunda"], ativo: true,
  };
  const snapshot = { cursor: "1", programs: [{ id, version: 1, data }] };
  let receive: ((value: unknown) => void) | undefined;
  const localPrograms = vi.fn(async (operation: string) => {
    if (operation === "status") return { owner: id };
    if (operation === "list") return snapshot;
    return true;
  });
  window.houseMixDesktop = {
    ...window.houseMixDesktop!,
    localPrograms,
    onLocalPrograms(callback) {
      receive = callback;
      return () => { receive = undefined; };
    },
  };
  const view = render(<ProgramaForm />);
  try {
    fireEvent.change(await screen.findByLabelText("E-mail"), { target: { value: "synthetic@example.test" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "Synthetic-only" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar no servidor local" }));
    await waitFor(() => expect(localPrograms).toHaveBeenCalledWith("watch"));
    expect((await screen.findAllByText(data.nome)).length).toBeGreaterThan(0);
    act(() => receive?.({
      cursor: "2", programs: [{ id, version: 2, data: { ...data, nome: "Atualização local" } }],
    }));
    expect((await screen.findAllByText("Atualização local")).length).toBeGreaterThan(0);
    fireEvent.click((await screen.findAllByTitle("Editar"))[0]);
    fireEvent.change(screen.getByPlaceholderText("Digite o nome do programa"), { target: { value: "Edição local" } });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(localPrograms).toHaveBeenCalledWith("write", expect.objectContaining({
      id,
      expected_version: 2,
      program: expect.objectContaining({ nome: "Edição local" }),
    })));
    expect(cloudQuery).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    delete window.houseMixDesktop;
  }
});
