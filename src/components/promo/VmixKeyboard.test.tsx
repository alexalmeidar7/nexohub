import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import VmixKeyboard, { inkOver } from "./VmixKeyboard";
import { isShortcut } from "@/lib/vmixKeys";
import { VMIX_POINTS_EVENT } from "@/lib/vmixInteractionAudit";
const keys = [{ id: "b1", nome: "CAMERA 1", shortcut: "1", category: "CAMERAS" }, { id: "b2", nome: "ABERTURA", shortcut: "Q", category: "EFEITOS" }, { id: "b3", nome: "HORA CERTA", shortcut: "Ctrl+F2" }];
beforeEach(() => localStorage.clear()); afterEach(cleanup);
const open = (answer: unknown = { state: "done", points: 2, names: ["Gabs"] }) => {
  const request = vi.fn(async (_op: string, value: { action: string }) => value.action === "state" ? { control: true, active: null } : answer);
  render(<VmixKeyboard shortcuts={keys} owner="o" request={request as never} onList={() => {}} onClose={() => {}} />);
  return { request, pressed: () => request.mock.calls.filter(call => call[1].action === "press").map(call => (call[1] as unknown as { button: string }).button) };
};
it("presses by click and by the real keyboard, and sends the points flying", async () => {
  const { pressed } = open(), points = vi.fn(); window.addEventListener(VMIX_POINTS_EVENT, points);
  await act(async () => { fireEvent.click(screen.getByTitle("CAMERA 1 (1)")); });
  await act(async () => { fireEvent.keyDown(window, { key: "q", code: "KeyQ" }); fireEvent.keyDown(window, { key: "q", code: "KeyQ", repeat: true }); fireEvent.keyDown(window, { key: "F2", ctrlKey: true }); fireEvent.keyDown(window, { key: "z" }); });
  expect(pressed()).toEqual(["b1", "b2", "b3"]); expect(points).toHaveBeenCalledTimes(3);
  expect((points.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ button_id: "b1", points: 2, locutores: ["Gabs"], user_id: "o" });
  window.removeEventListener(VMIX_POINTS_EVENT, points);
});
it("changes between the three keyboards and remembers the choice", async () => {
  open(); expect(document.querySelectorAll(".vk-key").length).toBeGreaterThan(40);
  for (const [name, css] of [["2", ".vk-big"], ["3", ".vk-desk"], ["1", ".vk-full"]]) { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); }); expect(document.querySelector(css)).toBeTruthy(); expect(document.querySelectorAll("[data-vmix-button]").length).toBe(3); expect(localStorage.getItem("housemix:locutor-teclado-tipo")).toBe(name); }
});
it("says when the vMix did not answer", async () => {
  open({ state: "failed", points: 0, names: [], reason: "O vMix não respondeu." }); await act(async () => { fireEvent.click(screen.getByTitle("ABERTURA (Q)")); });
  expect(screen.getByRole("alert").textContent).toBe("O vMix não respondeu.");
});
it("knows the keys with Shift and space, and the ink over the colour", () => {
  const event = (more: object) => ({ ctrlKey: false, altKey: false, shiftKey: false, key: "", ...more });
  expect(isShortcut(event({ key: "!", code: "Digit1", shiftKey: true }), "Shift+1")).toBe(true); expect(isShortcut(event({ key: " " }), "Space")).toBe(true); expect(isShortcut(event({ key: "1", ctrlKey: true }), "1")).toBe(false);
  expect([inkOver("#dfff1f"), inkOver("#0055ff")]).toEqual(["#101204", "#ffffff"]);
});
