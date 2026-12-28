import { normalizeLinkBioUrl } from "./linkBio";
import { resolveSponsorLogoUrl } from "./sponsorLogoResolver";

// Use registered artwork and exact legacy mappings, not approximate brand names.
export function linkBioImageCandidates(value: unknown): string[] {
  if (typeof value !== "string" || !value.trim()) return [];
  const raw = value.trim();
  const safe = (url: string) => {
    if (url.includes("default-sponsor-logo.png")) return "";
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(url)) return url;
    if (/^(?:housemix:\/\/desktop)?\/__housemix_program_media\/[a-f0-9]{64}$/.test(url)) return url;
    if (/^\/storage\/[A-Za-z0-9_./%-]+$/.test(url) && !url.includes("..") && !/%2e|%2f|%5c/i.test(url)) return url;
    const web = normalizeLinkBioUrl(url);
    return web.startsWith("https://") ? web : "";
  };
  return [...new Set([safe(resolveSponsorLogoUrl(raw)), safe(raw)].filter(Boolean))];
}
