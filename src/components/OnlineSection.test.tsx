import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import OnlineApproval from "./OnlineApproval";
import OnlineSection, { lastUse, onlineStatus } from "./OnlineSection";
import { deviceKey, deviceLabel, savedAccess, saveAccess } from "@/online-page/access";
import type { TeamList } from "@/lib/teamAccess";
afterEach(cleanup);
const list = (over: Partial<NonNullable<TeamList["online"]>> = {}): TeamList => ({ online: { enabled: true, state: "on", reason: null, host: null, ...over }, profiles: [], devices: [
  { id: "a", label: "Celular Android", online: false, since: "", email: "producao.interativafm@housemix.net", waiting: true }, { id: "b", label: "iPhone", online: false, since: "", email: "dono@radio.com", waiting: false, used: "2026-12-28T17:20:00Z" }] });
it("asks the principal before a device enters", async () => {
  const team = vi.fn(async (value: { op: string }) => value.op === "list" ? list() : { ok: true });
  render(<OnlineApproval team={team as never}/>);
  expect(await screen.findByText("Celular Android, acesso Produção")).toBeTruthy();
  fireEvent.click(screen.getByText("Recusar")); await waitFor(() => expect(team).toHaveBeenCalledWith({ op: "refuse", id: "a" }));
  fireEvent.click(await screen.findByText("Ver depois")); await waitFor(() => expect(screen.queryByText("Liberar este aparelho?")).toBeNull());
});
it("asks nothing while the online is off", async () => {
  const team = vi.fn(async () => list({ enabled: false, state: "off" })); render(<OnlineApproval team={team as never}/>);
  await waitFor(() => expect(team).toHaveBeenCalled()); expect(screen.queryByText("Liberar este aparelho?")).toBeNull();
});
it("switch and devices", () => {
  const act = vi.fn(async () => true); render(<OnlineSection list={list()} busy="" act={act}/>);
  fireEvent.click(screen.getByRole("switch")); expect(act).toHaveBeenCalledWith("online", { op: "online", open: false }, "House Mix Online desligado.");
  expect(screen.getByText("Ligado e funcionando")).toBeTruthy(); expect(screen.getByText("Produção, pediu para entrar")).toBeTruthy();
  expect(onlineStatus({ enabled: true, state: "error", reason: "site_key", host: null })[0]).toContain("Cloudflare");
  const now = new Date(2026, 11, 28, 18, 0); expect(lastUse(new Date(2026, 11, 28, 14, 20).toISOString(), now)).toBe("usado hoje às 14:20"); expect(lastUse(new Date(2026, 11, 27, 9).toISOString(), now)).toBe("usado ontem"); expect(lastUse(null)).toBe("ainda não usado");
});
it("each account has its own key in the device and only Nexo's addresses are used", () => {
  const key = deviceKey("hm-x.nexobrasil.net", "A@x.com"); expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/); expect(deviceKey("hm-x.nexobrasil.net", "a@x.com ")).toBe(key); expect(deviceKey("hm-x.nexobrasil.net", "b@x.com")).not.toBe(key); expect(deviceKey("hm-x.nexobrasil.net", "a@x.com", true)).not.toBe(key);
  saveAccess({ host: "outro.com", name: "", email: "", key, resume: "r" }); expect(savedAccess()).toBeNull(); saveAccess({ host: "hm-x.nexobrasil.net", name: "X", email: "a", key, resume: "r" }); expect(savedAccess()?.name).toBe("X");
  expect(deviceLabel("Mozilla/5.0 (iPhone; CPU)", 5)).toBe("iPhone"); expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0) Chrome/1 Safari/1", 0)).toBe("Computador Windows, Chrome"); expect(deviceLabel("Mozilla/5.0 (Linux; Android 15) Mobile Chrome/1", 5)).toBe("Celular Android");
});
