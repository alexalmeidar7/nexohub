// The station's client (desktop/local-program-api.cjs) in the browser: only the fingerprint it uses.
import { sha256 } from "@noble/hashes/sha2";
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
export function createHash(_name: string) {
  const hash = sha256.create();
  const self = { update(value: string | Uint8Array) { hash.update(typeof value === "string" ? new TextEncoder().encode(value) : value); return self; }, digest: (_as?: string) => hex(hash.digest()) };
  return self;
}
export const randomUUID = () => crypto.randomUUID();
export default { createHash, randomUUID };
