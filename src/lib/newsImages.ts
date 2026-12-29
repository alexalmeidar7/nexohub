import { supabase } from "@/integrations/supabase/client";
import { localMediaReference, localStation, localStationRequest } from "./localSupabase";
import { NEWS_THEMES, type NewsTheme } from "./newsThemes";
import { STATION_SETTINGS_ID } from "./vmixData";

/** Images of the news when the site has none. All of them are kept in the station's database, ready for the vMix. */
const WIDTH = 1920, HEIGHT = 1080;
type Feed = (kind: "image" | "photos", value: string) => Promise<{ ok: boolean; mime?: string; bytes?: Uint8Array; photos?: FreePhoto[]; error?: string }>;
export type FreePhoto = { url: string; credit: string };
const feed = () => window.houseMixDesktop?.tickerFeed as unknown as Feed | undefined;

export async function picture(source: Blob | string): Promise<ImageBitmap> {
  const blob = typeof source === "string" ? await (await fetch(source)).blob() : source;
  try { return await createImageBitmap(blob); }
  catch {
    // SVG and formats the direct reading does not know.
    const address = URL.createObjectURL(blob);
    try { const image = new Image(); image.src = address; await image.decode(); return await createImageBitmap(image, image.naturalWidth ? {} : { resizeWidth: 600, resizeHeight: 600 }); } finally { URL.revokeObjectURL(address); }
  }
}
const canvas = () => { const element = document.createElement("canvas"); element.width = WIDTH; element.height = HEIGHT; const context = element.getContext("2d"); if (!context) throw new Error("canvas_unavailable"); return { element, context }; };
async function store(element: HTMLCanvasElement): Promise<string> {
  const png = await new Promise<Blob | null>(resolve => element.toBlob(resolve, "image/png"));
  if (!png) throw new Error("image_not_ready");
  const bucket = supabase.storage.from("empresa-assets"), path = `noticias/${crypto.randomUUID()}.png`;
  const { error } = await bucket.upload(path, png, { contentType: "image/png" });
  const url = bucket.getPublicUrl(path).data.publicUrl;
  if (error || !localMediaReference(url)) throw new Error(error?.message || "image_not_saved");
  return url;
}
export async function downloadImage(url: string): Promise<Blob> {
  const answer = await feed()?.("image", url);
  if (!answer?.ok || !answer.bytes) throw new Error(answer?.error || "image_unavailable");
  return new Blob([new Uint8Array(answer.bytes) as BlobPart], { type: answer.mime });
}

let brand: Promise<{ logo: ImageBitmap | null; color: string }> | null = null;
/** Strongest colour of the logo. A grey or white logo keeps the blue of the House Mix. */
function logoColor(logo: ImageBitmap): string {
  const small = document.createElement("canvas"); small.width = small.height = 48;
  const context = small.getContext("2d", { willReadFrequently: true }); if (!context) return "#0055ff";
  context.drawImage(logo, 0, 0, 48, 48);
  const data = context.getImageData(0, 0, 48, 48).data, groups = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]], high = Math.max(r, g, b), low = Math.min(r, g, b);
    if (a < 200 || high - low < 70 || high < 70) continue;
    const key = [r, g, b].map(value => value >> 5).join(), group = groups.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    group.n++; group.r += r; group.g += g; group.b += b; groups.set(key, group);
  }
  const best = [...groups.values()].sort((x, y) => y.n - x.n)[0];
  if (!best || best.n < 30) return "#0055ff";
  let rgb = [best.r, best.g, best.b].map(value => value / best.n);
  // White letters go over it: a light colour gets darker until they read well.
  const light = (color: number[]) => { const [r, g, b] = color.map(value => { const part = value / 255; return part <= .03928 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  while (light(rgb) > .18) rgb = rgb.map(value => value * .94);
  return `rgb(${rgb.map(Math.round).join(",")})`;
}
export function stationBrand() {
  return brand ??= (async () => {
    const { data } = await supabase.from("empresa_config").select("*").maybeSingle();
    const address = String((data as { logo?: string } | null)?.logo ?? "");
    const logo = address ? await picture(address).catch(() => null) : null;
    return { logo, color: logo ? logoColor(logo) : "#0055ff" };
  })().catch(() => { brand = null; return { logo: null, color: "#0055ff" }; });
}
window.addEventListener("housemix:company-saved", () => { brand = null; });

/** "Arte da notícia": the headline over the station's colour, with the drawing of the subject and the logo. */
export async function newsArt(title: string, theme: NewsTheme): Promise<string> {
  const [{ logo, color }] = await Promise.all([stationBrand(), document.fonts.load("800 80px Montserrat").catch(() => [])]);
  const { element, context } = canvas(), { name, art } = NEWS_THEMES[theme];
  context.fillStyle = color; context.fillRect(0, 0, WIDTH, HEIGHT);
  const drawing = await picture(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 24 24" fill="none" stroke="#fff" color="#fff" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">${art}</svg>`], { type: "image/svg+xml" }));
  context.globalAlpha = .2; context.drawImage(drawing, WIDTH - 1020, HEIGHT - 1010, 1130, 1130); context.globalAlpha = 1;
  context.fillStyle = "#fff"; context.textBaseline = "alphabetic";
  context.font = "600 52px Montserrat, sans-serif"; context.fillText(name, 120, 160);
  let size = 128, lines: string[] = [];
  // The headline uses the largest size that fits in five lines.
  for (; size >= 56; size -= 6) {
    context.font = `800 ${size}px Montserrat, sans-serif`; lines = [];
    for (const word of title.trim().split(/\s+/)) { const last = lines[lines.length - 1]; if (last && context.measureText(last + " " + word).width <= 1330) lines[lines.length - 1] = last + " " + word; else lines.push(word); }
    if (lines.length <= 5 && lines.length * size * 1.12 <= 520 && lines.every(line => context.measureText(line).width <= 1500)) break;
  }
  lines.slice(0, 6).forEach((line, index) => context.fillText(line, 120, 220 + size + index * size * 1.12));
  if (logo) {
    const scale = Math.min(460 / logo.width, 190 / logo.height), width = logo.width * scale, height = logo.height * scale;
    context.fillStyle = "#fff"; context.beginPath(); context.roundRect(120, HEIGHT - 64 - height - 48, width + 48, height + 48, 32); context.fill();
    context.drawImage(logo, 144, HEIGHT - 64 - height - 24, width, height);
  }
  return store(element);
}
/** A photo filling the 16:9 frame, with the credit when it needs one. */
export async function framedPhoto(source: Blob | string, credit = ""): Promise<string> {
  const photo = await picture(source), { element, context } = canvas(), scale = Math.max(WIDTH / photo.width, HEIGHT / photo.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(photo, (WIDTH - photo.width * scale) / 2, (HEIGHT - photo.height * scale) * .35, photo.width * scale, photo.height * scale);
  if (credit) {
    await document.fonts.load("500 26px Montserrat").catch(() => []);
    const text = `Foto: ${credit}`; context.font = "500 26px Montserrat, sans-serif"; context.textBaseline = "middle";
    const width = Math.min(1100, context.measureText(text).width);
    context.fillStyle = "rgba(0,0,0,.62)"; context.beginPath(); context.roundRect(WIDTH - width - 68, HEIGHT - 76, width + 44, 50, 25); context.fill();
    context.fillStyle = "#fff"; context.fillText(text, WIDTH - width - 46, HEIGHT - 50, 1100);
  }
  return store(element);
}
export async function freePhotos(subject: string): Promise<FreePhoto[]> {
  const answer = await feed()?.("photos", subject);
  if (!answer?.ok) throw new Error(answer?.error || "photos_unavailable");
  return answer.photos ?? [];
}
export type PhotoShelf = Partial<Record<NewsTheme, string[]>>;
type SettingsRow = { id: string; version: number; data: Record<string, unknown> };
async function settings(): Promise<SettingsRow | undefined> {
  const page = await localStationRequest()?.("commercial-list", "station-settings") as { rows: SettingsRow[] } | undefined;
  return page?.rows?.find(row => row.id === STATION_SETTINGS_ID);
}
/** The station's own photos, by subject. */
export const readShelf = async (): Promise<PhotoShelf> => ((await settings())?.data.news_photos ?? {}) as PhotoShelf;
export async function changeShelf(theme: NewsTheme, change: (photos: string[]) => string[]): Promise<PhotoShelf> {
  const row = await settings(), shelf = { ...((row?.data.news_photos ?? {}) as PhotoShelf) };
  shelf[theme] = change(shelf[theme] ?? []).slice(0, 60);
  await localStationRequest()?.("commercial-save", { domain: "station-settings", id: STATION_SETTINGS_ID, expectedVersion: row?.version ?? 0, operationId: crypto.randomUUID(), inactive: false, data: { news_photos: shelf } });
  return shelf;
}
export const canMakeImages = () => Boolean(localStation());
