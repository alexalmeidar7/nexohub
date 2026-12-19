import { describe, expect, it } from "vitest";
import { createCachedReader } from "./cachedReader";

const deferred = <T,>() => {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

describe("createCachedReader", () => {
  it("shares one request among concurrent reads and serves the cache until it expires", async () => {
    let clock = 0, calls = 0;
    const reader = createCachedReader(async (key) => `${key}:${++calls}`, 30_000, () => clock);
    const [a, b] = await Promise.all([reader.get("u"), reader.get("u")]);
    expect([a, b, calls]).toEqual(["u:1", "u:1", 1]);
    clock = 29_999;
    expect(await reader.get("u")).toBe("u:1");
    clock = 30_000;
    expect(await reader.get("u")).toBe("u:2");
    expect(await reader.get("other")).toBe("other:3");
  });

  it("forced reads bypass the cache and a change during a request triggers exactly one more read", async () => {
    const gates = [deferred<string>(), deferred<string>()];
    let calls = 0;
    const reader = createCachedReader(() => gates[calls++].promise, 30_000);
    const first = reader.get("u");
    void reader.get("u", true);
    void reader.get("u", true);
    expect(calls).toBe(1);
    gates[0].resolve("old");
    await Promise.resolve(); await Promise.resolve();
    expect(calls).toBe(2);
    gates[1].resolve("new");
    expect(await first).toBe("new");
    expect(await reader.get("u")).toBe("new");
    expect(calls).toBe(2);
  });

  it("does not cache failures", async () => {
    let calls = 0;
    const reader = createCachedReader(async () => { if (++calls === 1) throw new Error("down"); return "ok"; }, 30_000);
    await expect(reader.get("u")).rejects.toThrow("down");
    expect(await reader.get("u")).toBe("ok");
    expect(calls).toBe(2);
  });
});
