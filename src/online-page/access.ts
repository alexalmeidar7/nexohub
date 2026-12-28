/** The way from this phone or computer to the station: which address, this device's own key and its session. */
export type Radio = { nome: string; endereco: string };
export type Saved = { host: string; name: string; email: string; key: string; resume: string };
const SAVED = "housemix-online:acesso", KEYS = "housemix-online:aparelho";
const read = <T,>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; } };
const write = (key: string, value: unknown) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window */ } };
const HOST = import.meta.env.VITE_ONLINE_TEST === "true" ? /^[a-z0-9.:-]+$/ : /^hm-[a-z0-9-]{1,60}\.nexobrasil\.net$/;
export const stationUrl = (host: string) => (import.meta.env.VITE_ONLINE_TEST === "true" ? "http://" : "https://") + host;

export const savedAccess = () => { const value = read<Saved>(SAVED); return value && HOST.test(value.host ?? "") && value.key && value.resume ? value : null; };
export const saveAccess = (value: Saved | null) => write(SAVED, value);
/** One key for each account in this device: the owner authorizes it once and it is never sent to anyone else. */
export function deviceKey(host: string, email: string, fresh = false) {
  const keys = read<Record<string, string>>(KEYS) ?? {}, id = host + "|" + email.trim().toLowerCase();
  if (fresh || !/^[A-Za-z0-9_-]{43}$/.test(keys[id] ?? "")) {
    keys[id] = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    write(KEYS, keys);
  }
  return keys[id];
}
export function deviceLabel(agent = navigator.userAgent, touch = navigator.maxTouchPoints) {
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touch > 1)) return "iPad";
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? "Celular Android" : "Tablet Android";
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "navegador";
  return `${/Windows/.test(agent) ? "Computador Windows" : /Macintosh/.test(agent) ? "Mac" : "Computador"}, ${browser}`;
}
export class AccessError extends Error { constructor(public code: string) { super(code); } }
async function post(url: string, body: unknown, ms = 20_000) {
  let response: Response;
  try { response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }); }
  catch { throw new AccessError("offline"); }
  const value = await response.json().catch(() => null) as Record<string, unknown> | null;
  return { status: response.status, value };
}
/** Nexo's site only says which station the e-mail belongs to. The password goes straight to the station. */
export async function findRadios(email: string): Promise<Radio[]> {
  const { status, value } = await post("/nexo-master/index.php?r=onde", { email: email.trim() }).catch(() => { throw new AccessError("site"); });
  if (status === 429) throw new AccessError("many");
  if (status !== 200 || !Array.isArray(value?.radios)) throw new AccessError("site");
  return (value.radios as Radio[]).filter(radio => HOST.test(radio?.endereco ?? ""));
}
export type State = "waiting" | "authorized" | "refused";
export async function askEntry(host: string, email: string, password: string, key: string): Promise<{ state: State; station: string }> {
  const { status, value } = await post(stationUrl(host) + "/v1/online/enter", { email: email.trim(), password, device_key: key, label: deviceLabel() });
  if (status === 401) throw new AccessError("password");
  if (status === 429) throw new AccessError("many");
  if (value?.state === "waiting" || value?.state === "authorized" || value?.state === "refused") return { state: value.state, station: String(value.station ?? "") };
  throw new AccessError("offline");
}
export async function entryState(host: string, key: string): Promise<State> {
  const { value } = await post(stationUrl(host) + "/v1/online/state", { device_key: key }, 10_000);
  if (value?.state === "waiting" || value?.state === "authorized" || value?.state === "refused") return value.state;
  throw new AccessError("offline");
}
export function accessMessage(reason: unknown) {
  const code = reason instanceof AccessError ? reason.code : "";
  if (code === "password") return "E-mail ou senha incorretos.";
  if (code === "many") return "Muitas tentativas. Aguarde 15 minutos e tente de novo.";
  if (code === "unknown") return "Não encontrei esse e-mail. Confira se está certo e se o House Mix Online está ligado na rádio.";
  if (code === "removed") return "Este aparelho foi removido na rádio. Entre de novo para pedir outra autorização.";
  if (code === "refused") return "A rádio não autorizou este aparelho.";
  if (code === "site") return "Não foi possível abrir agora. Confira a internet e tente de novo.";
  return "O computador principal da rádio não respondeu. Confira se ele está ligado, com o House Mix aberto e com internet.";
}
