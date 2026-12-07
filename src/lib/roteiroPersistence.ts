/** Compare persisted roteiro JSON independently of JSONB key order and legacy encoding. */
function decodeRoteiroJson(value: unknown): unknown {
  let parsed = value;
  for (let i = 0; i < 2 && typeof parsed === "string"; i++) parsed = JSON.parse(parsed);
  return parsed;
}
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return "{" + Object.keys(obj).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(obj[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? "undefined";
}
export function roteiroContentMatches(saved: unknown, expected: unknown): boolean {
  try {
    const left = decodeRoteiroJson(saved);
    const right = decodeRoteiroJson(expected);
    if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
    return canonicalJson(left) === canonicalJson(right);
  } catch { return false; }
}
export function cleanRoteiroId(value: string | null | undefined): string | null {
  const id = value?.replace(/^express_/, "").replace(/^rot_/, "") || "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}
