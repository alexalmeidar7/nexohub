/**
 * Hidden window of the House Mix that answers the scene page opened in the vMix (desktop/scene-server.cjs):
 * calls the same bridge as the screens, and repeats live channels, events and the song of this computer.
 */
type Request = { id: string; method: string; args: unknown[] };
type Relay = { onRequest: (callback: (request: Request) => void) => () => void; reply: (id: string, ok: boolean, value: unknown) => void; push: (message: unknown) => void };
type Bridge = Record<string, (...args: unknown[]) => unknown>;
/** The song on air and the scene's last configuration. Nothing else of this computer's storage leaves it. */
export const sharedKey = (key: string) => key === "cenario_interativo_config_cache_v1" || (/music/i.test(key) && !/session|token|password|auth/i.test(key));

export function startSceneRelay(relay: Relay, desktop: Bridge, storage: Storage = localStorage) {
  const channels = new Map<string, BroadcastChannel>(), listening = new Set<string>();
  const channel = (name: string) => {
    let bus = channels.get(name);
    if (!bus) {
      channels.set(name, bus = new BroadcastChannel(name));
      bus.onmessage = ({ data }) => relay.push({ tipo: "canal", nome: name, data });
    }
    return bus;
  };
  const answer = async ({ method, args }: Request): Promise<unknown> => {
    if (method === "__guardado") return Object.fromEntries(Object.keys(storage).filter(sharedKey).map(key => [key, storage.getItem(key)]));
    if (method === "__canal") { channel(String(args[0])); return true; }
    if (method === "__enviar") { channel(String(args[0])).postMessage(args[1]); return true; }
    if (method === "__ouvir") {
      const name = String(args[0]);
      if (!listening.has(name) && typeof desktop[name] === "function") { listening.add(name); desktop[name]((value: unknown) => relay.push({ tipo: "evento", nome: name, value })); }
      return true;
    }
    if (typeof desktop[method] !== "function") throw new Error("not_available");
    return await desktop[method](...args);
  };
  window.addEventListener("storage", ({ key, newValue }) => { if (key && sharedKey(key)) relay.push({ tipo: "guardado", itens: { [key]: newValue } }); });
  relay.onRequest(request => { void answer(request).then(value => relay.reply(request.id, true, value ?? null), error => relay.reply(request.id, false, error instanceof Error ? error.message : String(error))); });
}
