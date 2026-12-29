import { claimVmixAutomation, releaseVmixAutomation } from "./vmixAutomationClaim";

type Request = (operation: never, value?: unknown) => Promise<unknown>;
export type KeyResult = { ok: boolean; points: number; names: string[]; reason?: string };
export type KeyAnswer = { state: "done" | "failed" | "offline" | "timeout" | "busy"; points?: number; names?: string[]; reason?: string };
const ask = (request: Request, value: unknown) => (request as unknown as (operation: string, value: unknown) => Promise<unknown>)("vmix-keys", value);

/** "ctrl+1", "q", "f3", "space": the names a shortcut can have for the pressed key. With Shift, the 1 of the top row arrives as "!". */
export function pressedKeys(event: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "key"> & { code?: string }): string[] {
  const before = `${event.ctrlKey ? "ctrl+" : ""}${event.altKey ? "alt+" : ""}${event.shiftKey ? "shift+" : ""}`, name = event.key === " " ? "space" : event.key.toLowerCase();
  const place = /^(?:Digit|Key)([0-9A-Z])$/.exec(event.code ?? "")?.[1]?.toLowerCase();
  return [...new Set([name, place].filter(Boolean).map(key => before + key))];
}
export const isShortcut = (event: Parameters<typeof pressedKeys>[0], shortcut: unknown) => typeof shortcut === "string" && pressedKeys(event).includes(shortcut.trim().toLowerCase());
export const typing = (target: EventTarget | null) => /^(?:INPUT|TEXTAREA|SELECT)$/.test((target as HTMLElement | null)?.tagName ?? "") || Boolean((target as HTMLElement | null)?.isContentEditable);

/** vMix Control: receives the keys pressed in the Locutor of any computer. Only the screen that runs the vMix in this computer listens. */
export function receiveVmixKeys(request: Request, execute: (button: string) => Promise<KeyResult>): () => void {
  let live = true;
  const pause = (ms: number) => new Promise(done => window.setTimeout(done, ms));
  void (async () => {
    for (let failures = 0; live;) {
      const turn = "teclado:" + crypto.randomUUID();
      if (!await claimVmixAutomation(turn)) { await pause(2000); continue; }
      releaseVmixAutomation(turn);
      try {
        const { key } = await ask(request, { action: "next" }) as { key: { id: string; button: string } | null };
        failures = 0; if (!key || !live) continue;
        if (!(await ask(request, { action: "take", id: key.id }) as { go: boolean }).go) continue;
        // Not waited for: the next key does not stay behind a slow command.
        void execute(key.button).catch(error => ({ ok: false, points: 0, names: [], reason: error instanceof Error ? error.message : "" })).then(result => ask(request, { action: "result", id: key.id, ...result })).catch(error => console.warn("[Teclado]", error));
      } catch { failures++; await pause(Math.min(15_000, 1500 * failures)); }
    }
  })();
  return () => { live = false; };
}
export const announceActive = (request: Request, button: string | null) => void ask(request, { action: "active", button }).catch(() => undefined);

export const pressVmixKey = (request: Request, button: string) => ask(request, { action: "press", id: crypto.randomUUID(), button }) as Promise<KeyAnswer>;
export const vmixKeysState = (request: Request) => ask(request, { action: "state" }) as Promise<{ control: boolean; active: string | null }>;
