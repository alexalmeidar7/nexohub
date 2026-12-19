import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import LocalInteractivity, { type InteractivityRequest } from "@/components/LocalInteractivity";

afterEach(cleanup);

const activity = {
  id: "12345678-1234-1234-1234-123456789012",
  kind: "poll", state: "open", version: 2, title: "Enquete da rádio",
  choices: ["Rock", "Samba"], answer: null,
};

function localRequest() {
  return vi.fn<InteractivityRequest>(async (method, path) => {
    if (method === "POST" && path.endsWith("/votes")) return { cursor: "2" };
    if (method === "GET" && path === "/head") return { cursor: "1", longPoll: false };
    if (method === "GET" && path === "/activities") return { rows: [activity], next: null };
    if (method === "GET" && path === "/chat") return { rows: [] };
    throw Error("unexpected_route");
  });
}

it("lets an operator submit one vote through the local transport", async () => {
  const request = localRequest();
  render(<LocalInteractivity request={request} role="operator" />);
  fireEvent.click(await screen.findByRole("button", { name: "Rock" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(
    "POST", "/activities/" + activity.id + "/votes",
    expect.objectContaining({ choice: 0, operationId: expect.any(String) }),
  ));
  expect(await screen.findByText("Voto registrado.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Samba" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Salvar rascunho" })).toBeNull();
});

it("keeps viewer sessions read only", async () => {
  render(<LocalInteractivity request={localRequest()} role="viewer" />);
  expect(await screen.findByText(activity.title)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Rock" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Enviar mensagem" })).toBeNull();
  expect(screen.getByRole("button", { name: "Ver resultados" })).toBeVisible();
});

it("edits a draft in place using its confirmed server version", async () => {
  const draft = { ...activity, state: "draft", title: "Rascunho" };
  const request = vi.fn<InteractivityRequest>(async (method, path) => {
    if (method === "PUT") return { id: draft.id, version: 3 };
    if (path === "/head") return { cursor: "1", longPoll: false };
    if (path === "/activities") return { rows: [draft], next: null };
    if (path === "/chat") return { rows: [] };
    throw Error("unexpected_route");
  });
  render(<LocalInteractivity request={request} role="owner" />);
  fireEvent.click(await screen.findByRole("button", { name: "Editar rascunho" }));
  expect(screen.getByRole("button", { name: "Abrir votação" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Título" }), { target: { value: "Título revisado" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith("PUT", "/activities/" + activity.id,
    expect.objectContaining({ title: "Título revisado", expectedVersion: 2, state: "draft" })));
  expect(await screen.findByRole("heading", { name: "Título revisado" })).toBeVisible();
});
