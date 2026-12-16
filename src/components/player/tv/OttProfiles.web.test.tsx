import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import OttProfiles from "./OttProfiles";

vi.mock("@/lib/playerTvApp", async (original) => ({
  ...await original<typeof import("@/lib/playerTvApp")>(),
  isPlayerTvApp: () => false, isPlayerOtt: () => true,
}));
vi.mock("./tvAudio", () => ({ unlockTvRadio: vi.fn() }));
vi.mock("./TvProgramReminders", () => ({ ReminderList: () => null }));
afterEach(cleanup);

function account() {
  const profile = { nome:"Principal", email:"", cpf:"", whatsapp:"", sexo:"", estado:"",
    cidade:"", setor:"", data_nascimento:"", avatar_url:"" };
  const sub = { id:"secondary", name:"Segundo", avatar_url:"" };
  const actions = { onContinue:vi.fn(), onSwitch:vi.fn(), onSave:vi.fn(), onAdd:vi.fn(),
    onUpdateSub:vi.fn(), onDeleteSub:vi.fn(), onLogin:vi.fn(), onLogout:vi.fn() };
  render(<OttProfiles authenticated profile={profile} profiles={[sub]} avatars={[]} {...actions}/>);
  return { sub, ...actions };
}

const press = (name:string) => fireEvent.click(screen.getByRole("button", {name}));

it("edits only the selected secondary profile and preserves its id", async () => {
  const actions = account();
  press("Minha Rádio");
  fireEvent.change(screen.getByDisplayValue("Segundo"), { target:{value:"Outro"} });
  press("Salvar");
  await screen.findByRole("button", {name:"Entrar no perfil Principal"});
  expect(actions.onUpdateSub).toHaveBeenCalledWith({...actions.sub, name:"Outro"});
  expect(actions.onSave).not.toHaveBeenCalled();
});

it("waits for explicit logout confirmation", () => {
  const actions = account();
  press("Sair");
  expect(actions.onLogout).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", {name:"Sair"}));
  expect(actions.onLogout).toHaveBeenCalledTimes(1);
});

it("switches once to the chosen listener even on repeated activation", async () => {
  const actions = account();
  press("Entrar no perfil Segundo");
  press("Entrar no perfil Segundo");
  await waitFor(() => expect(actions.onSwitch).toHaveBeenCalledWith(actions.sub));
  expect(actions.onSwitch).toHaveBeenCalledTimes(1);
  expect(actions.onContinue).not.toHaveBeenCalled();
});

it("keeps the session on cancel and submits a trimmed new profile", async () => {
  const actions = account();
  press("Sair");
  press("Cancelar");
  expect(actions.onLogout).not.toHaveBeenCalled();
  press("Criar novo perfil");
  const input = screen.getByPlaceholderText("Digite o nome do perfil");
  await waitFor(() => expect(document.activeElement).toBe(input));
  fireEvent.change(input, {target:{value:"  Perfil local  "}});
  press("Criar perfil");
  await screen.findByRole("button", {name:"Entrar no perfil Principal"});
  expect(actions.onAdd).toHaveBeenCalledWith("Perfil local", "/avatars/usr-default.png");
});
