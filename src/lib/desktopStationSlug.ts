// Only a known owner + candidate pair may shorten an existing station path.
const compatibility: string[] = /* HMD_XML_PATHS */ [];
const mirrors = new Map<string,string>();
export function xmlMirror(slug:string) { return mirrors.get(slug); }
export async function desktopStationSlug(owner: string, name: string, hashes = compatibility) {
  const full = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "").slice(0, 32);
  const candidate = full.replace(/(fm|am)\d+$/, "$1");
  if (hashes.length) {
    const input = new TextEncoder().encode(owner.toLowerCase() + "/" + candidate);
    const digest = await crypto.subtle.digest("SHA-256", input);
    const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    if (hashes.includes(hex)) {
      const suffix = (/* HMD_XML_SUFFIXES */ {} as Record<string,string>)[hex];
      if (suffix && /^\d{2,4}$/.test(suffix)) mirrors.set(candidate,candidate+suffix);
      return candidate;
    }
  }
  return full;
}
