import { afterEach, describe, expect, it, vi } from "vitest";
import { createHouseMixRevisionCoordinator, type Revision } from "./housemixRevisionSync";
afterEach(() => vi.useRealTimers());

describe("House Mix persistent revision reconciliation", () => {
  it("recovers a silently lost broadcast with one small read and ignores duplicate revisions", async () => {
    vi.useFakeTimers();
    let rows: Revision[] = [{ module: "music", revision: 1 }, { module: "script", revision: 1 }];
    const read = vi.fn(async () => rows);
    const apply = vi.fn(async () => true);
    const sync = createHouseMixRevisionCoordinator({ read, online: () => true, criticalIntervalMs: 1000, debounceMs: 10 });
    sync.watch(["music", "script"], apply);
    await vi.advanceTimersByTimeAsync(10);
    expect(apply.mock.calls).toEqual([["music",1],["script",1]]);
    rows = [{ module: "music", revision: 2 }, { module: "script", revision: 1 }];
    await vi.advanceTimersByTimeAsync(1010);
    expect(apply.mock.calls.at(-1)).toEqual(["music",2]);
    sync.wake(); sync.wake();
    await vi.advanceTimersByTimeAsync(10);
    expect(read).toHaveBeenCalledTimes(3);
    expect(apply).toHaveBeenCalledTimes(3);
    sync.stop();
  });
  it("does not let a slow scene block music, or acknowledge a newer revision with an older apply", async () => {
    vi.useFakeTimers();
    let rows: Revision[] = [{ module: "scenes", revision: 1 }, { module: "music", revision: 1 }];
    let finish!: (value: boolean) => void;
    const apply = vi.fn((module: string, revision: number) =>
      module === "scenes" && revision === 1 ? new Promise<boolean>(resolve => { finish = resolve; }) : Promise.resolve(true));
    const sync = createHouseMixRevisionCoordinator({ read: async () => rows, online: () => true, debounceMs: 10 });
    sync.watch(["scenes","music"],apply);
    await vi.advanceTimersByTimeAsync(10);
    rows = [{ module:"scenes",revision:2 },{ module:"music",revision:2 }];
    sync.wake(); await vi.advanceTimersByTimeAsync(10);
    expect(apply.mock.calls).toEqual([["scenes",1],["music",1],["music",2]]);
    finish(true); await vi.advanceTimersByTimeAsync(0);
    expect(apply.mock.calls.at(-1)).toEqual(["scenes",2]);
    sync.stop();
  });
  it("retries failed apply, recovers offline state on reconnect, and stops after release", async () => {
    vi.useFakeTimers();
    let online = false;
    const read = vi.fn(async () => [{ module:"script",revision:"3" }]);
    const apply = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const sync = createHouseMixRevisionCoordinator({read,online:()=>online,criticalIntervalMs:1000,debounceMs:10});
    const release = sync.watch(["script"],apply);
    await vi.advanceTimersByTimeAsync(3000); expect(read).not.toHaveBeenCalled();
    online = true; sync.wake(); await vi.advanceTimersByTimeAsync(10);
    expect(apply).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1010);
    expect(apply).toHaveBeenCalledTimes(2);
    release(); await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledTimes(2);
    sync.stop();
  });
  it("keeps separate acknowledgements for multiple consumers", async () => {
    vi.useFakeTimers();
    const sync = createHouseMixRevisionCoordinator({read:async()=>[{module:"scenes",revision:7}],online:()=>true,debounceMs:10});
    const first = vi.fn(async()=>true), second = vi.fn(async()=>true);
    const release = sync.watch(["scenes"],first);
    await vi.advanceTimersByTimeAsync(10);
    sync.watch(["scenes"],second); await vi.advanceTimersByTimeAsync(10);
    expect(first).toHaveBeenCalledTimes(1); expect(second).toHaveBeenCalledWith("scenes",7);
    release(); sync.stop();
  });
});
