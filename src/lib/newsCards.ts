import { supabase } from "@/integrations/supabase/client";
import { picture, stationBrand } from "./newsImages";
import { NEWS_THEMES, newsTheme, type NewsTheme } from "./newsThemes";

/** Feed (4:5) and stories (9:16) cards of a news item, in the three approved models, with the brand of the station. */
export type CardModel = "foto" | "quadro" | "titulo";
export type CardFormat = "feed" | "stories";
export type CardBrand = { model: CardModel; primary: string; highlight: string; detail: string; font: string; logo: string; plate: LogoPlate; plateColor: string };
export type LogoPlate = "nenhum" | "quadrado" | "circulo";
export const PLATES: { key: LogoPlate; name: string }[] = [{ key: "nenhum", name: "Sem fundo" }, { key: "quadrado", name: "Quadrado" }, { key: "circulo", name: "Círculo" }];
export type CardNews = { titulo: string; subtitulo?: string; assunto?: string; imagemUrl?: string; imagemArte?: boolean; texto?: string };
export const MODELS: { key: CardModel; name: string; help: string }[] = [
  { key: "foto", name: "Foto cheia", help: "A foto ocupa a arte toda." }, { key: "quadro", name: "Quadro", help: "Foto no quadro, sobre a cor da rádio." }, { key: "titulo", name: "Título grande", help: "O título vem primeiro." }];
export const FORMATS: Record<CardFormat, { name: string; width: number; height: number }> = { feed: { name: "Feed", width: 1080, height: 1350 }, stories: { name: "Stories", width: 1080, height: 1920 } };
/** Fonts inside the program. Any other name is a font installed in the computer. */
export const CARD_FONTS = ["Montserrat", "Bricolage Grotesque", "Archivo", "Poppins", "Barlow Condensed", "Anton"];

type Rgb = [number, number, number];
export const rgb = (value: string): Rgb => {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim())?.[1]; if (hex) return [0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
  const parts = value.match(/\d+/g)?.slice(0, 3).map(Number); return parts?.length === 3 ? parts as Rgb : [0, 85, 255];
};
export const hex = (color: Rgb) => "#" + color.map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("");
const light = (color: Rgb) => { const [r, g, b] = color.map(value => { const part = value / 255; return part <= .03928 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
const mix = (a: Rgb, b: Rgb, part: number) => a.map((value, index) => value + (b[index] - value) * part) as Rgb;
const WHITE: Rgb = [255, 255, 255], BLACK: Rgb = [0, 0, 0];
/** The wished colour when it reads well over the background; otherwise the first of the others that does. */
export function readable(wish: Rgb, over: Rgb, others: Rgb[] = []): string {
  const list = [wish, ...others, WHITE, mix(over, BLACK, .82), BLACK], good = list.find(color => contrast(color, over) >= 4.5);
  return hex(good ?? list.reduce((best, color) => contrast(color, over) > contrast(best, over) ? color : best));
}

/** Two strong colours of the logo: the darker one goes in the background, the other one in the headline. */
function logoColors(logo: ImageBitmap): Rgb[] {
  const small = document.createElement("canvas"); small.width = small.height = 64;
  const context = small.getContext("2d", { willReadFrequently: true }); if (!context) return [];
  context.drawImage(logo, 0, 0, 64, 64);
  const data = context.getImageData(0, 0, 64, 64).data, groups = new Map<string, { n: number; sum: Rgb }>();
  for (let i = 0; i < data.length; i += 4) {
    const color: Rgb = [data[i], data[i + 1], data[i + 2]], high = Math.max(...color), low = Math.min(...color);
    if (data[i + 3] < 200 || high - low < 60 || high < 60) continue;
    const key = color.map(value => value >> 5).join(), group = groups.get(key) ?? { n: 0, sum: [0, 0, 0] as Rgb };
    group.n++; group.sum = group.sum.map((value, index) => value + color[index]) as Rgb; groups.set(key, group);
  }
  const list = [...groups.values()].filter(group => group.n >= 40).sort((a, b) => b.n - a.n).map(group => group.sum.map(value => value / group.n) as Rgb), chosen: Rgb[] = [];
  for (const color of list) if (chosen.length < 2 && !chosen.some(other => Math.hypot(...color.map((value, index) => value - other[index])) < 110)) chosen.push(color);
  return chosen;
}
export async function defaultBrand(): Promise<CardBrand> {
  const { logo } = await stationBrand(), colors = logo ? logoColors(logo) : [];
  const [dark, bright] = colors.length > 1 ? [...colors].sort((a, b) => light(a) - light(b)) : [colors[0], undefined];
  // White letters go over the main colour.
  let primary: Rgb = dark ?? [0, 85, 255]; while (contrast(primary, WHITE) < 4.6) primary = mix(primary, BLACK, .06);
  const highlight: Rgb = bright && contrast(bright, primary) >= 3 ? bright : WHITE;
  return { model: "quadro", primary: hex(primary), highlight: hex(highlight), detail: hex(mix(primary, WHITE, .82)), font: "Montserrat", logo: "", plate: "nenhum", plateColor: "#ffffff" };
}
export async function readBrand(saved?: Partial<CardBrand>): Promise<CardBrand> {
  const base = await defaultBrand();
  return { ...base, ...Object.fromEntries(Object.entries(saved ?? {}).filter(([, value]) => value)) };
}
async function companyLogo(): Promise<string> {
  const { data } = await supabase.from("empresa_config").select("*").maybeSingle(); return String((data as { logo?: string } | null)?.logo ?? "");
}
const pictures = new Map<string, Promise<ImageBitmap | null>>();
function load(url: string): Promise<ImageBitmap | null> {
  if (!url) return Promise.resolve(null);
  let ready = pictures.get(url);
  if (!ready) { ready = picture(url).catch(() => { pictures.delete(url); return null; }); pictures.set(url, ready); if (pictures.size > 24) pictures.delete(pictures.keys().next().value!); }
  return ready;
}

/** Lines as even as possible, in the largest size that fits. */
function fit(context: CanvasRenderingContext2D, text: string, font: (size: number) => string, box: { width: number; height: number; max: number; min: number; line: number; spacing: number }) {
  const words = text.trim().split(/\s+/);
  const wrap = (width: number) => { const lines: string[] = []; for (const word of words) { const last = lines[lines.length - 1]; if (last !== undefined && context.measureText(last + " " + word).width <= width) lines[lines.length - 1] = last + " " + word; else lines.push(word); } return lines; };
  let size = box.max, lines: string[] = [];
  for (; ; size -= 4) {
    context.font = font(size); context.letterSpacing = `${size * box.spacing}px`; lines = wrap(box.width);
    if (size <= box.min || lines.length * size * box.line <= box.height && lines.every(line => context.measureText(line).width <= box.width)) break;
  }
  let low = 0, high = box.width;
  for (let turn = 0; turn < 12; turn++) { const middle = (low + high) / 2, tried = wrap(middle); if (tried.length === lines.length && tried.every(line => context.measureText(line).width <= middle)) high = middle; else low = middle; }
  lines = wrap(high); context.letterSpacing = "0px";
  return { size, lines, height: lines.length * size * box.line };
}
type Text = ReturnType<typeof fit>;
function write(context: CanvasRenderingContext2D, text: Text, font: (size: number) => string, box: { line: number; spacing: number }, x: number, y: number, color: string) {
  context.font = font(text.size); context.letterSpacing = `${text.size * box.spacing}px`; context.fillStyle = color; context.textBaseline = "alphabetic"; context.textAlign = "left";
  text.lines.forEach((line, index) => context.fillText(line, x, y + index * text.size * box.line + text.size * (box.line / 2 + .35)));
  context.letterSpacing = "0px";
}
const HEAD = { line: 1, spacing: -.02 }, SUB = { line: 1.35, spacing: 0 };

export async function renderCard(news: CardNews, brand: CardBrand, format: CardFormat): Promise<HTMLCanvasElement> {
  const { width, height } = FORMATS[format], stories = format === "stories", element = document.createElement("canvas"); element.width = width; element.height = height;
  const context = element.getContext("2d"); if (!context) throw new Error("canvas_unavailable");
  const family = `"${brand.font.replace(/["\\]/g, "")}", Montserrat, sans-serif`, head = (size: number) => `800 ${size}px ${family}`, sub = (size: number) => `500 ${size}px Montserrat, sans-serif`, bold = (size: number) => `700 ${size}px Montserrat, sans-serif`;
  const [photo, file] = await Promise.all([news.imagemArte ? null : load(news.imagemUrl ?? ""), load(brand.logo || await companyLogo()), document.fonts.load(head(80), news.titulo).catch(() => []), document.fonts.load(sub(36), news.titulo).catch(() => []), document.fonts.load(bold(30), news.titulo).catch(() => [])]);
  const main = rgb(brand.primary), bright = rgb(brand.highlight), detail = rgb(brand.detail), deep = mix(main, BLACK, .55);
  const theme: NewsTheme = newsTheme(news.titulo, news.texto ?? news.subtitulo ?? ""), subject = news.assunto?.trim() || (theme === "geral" ? "Notícia" : NEWS_THEMES[theme].name), title = news.titulo.trim() || "Título da notícia", subtitle = news.subtitulo?.trim() ?? "";
  context.imageSmoothingQuality = "high";
  // The photo in the frame. Without one, the drawing of the subject over the station's colour.
  const frame = async (x: number, y: number, w: number, h: number, radii: number | number[], base: Rgb) => {
    context.save(); context.beginPath(); context.roundRect(x, y, w, h, radii); context.clip();
    if (photo) { const scale = Math.max(w / photo.width, h / photo.height), pw = photo.width * scale, ph = photo.height * scale; context.drawImage(photo, x + (w - pw) / 2, y + (h - ph) * .35, pw, ph); }
    else {
      context.fillStyle = hex(base); context.fillRect(x, y, w, h);
      const drawing = await load(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 24 24" fill="none" stroke="#fff" color="#fff" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">${NEWS_THEMES[theme].art}</svg>`)}`);
      const size = Math.min(w, h) * .72; if (drawing) { context.globalAlpha = .3; context.drawImage(drawing, x + (w - size) / 2, y + (h - size) * (stories ? .3 : .36), size, size); context.globalAlpha = 1; }
    }
    context.restore();
  };
  const logo = file ? await trimmed(file) : null, round = logo ? isRound(logo) : false;
  // (cx, cy) is the centre of the logo. Without background it goes alone; the station may choose a square or a circle behind it.
  const mark = (cx: number, cy: number, size: number, right?: number) => {
    if (!logo) return;
    const sized = (width: number, height: number) => { const scale = Math.min(width / logo.width, height / logo.height); return [logo.width * scale, logo.height * scale]; };
    const left = (width: number) => right === undefined ? cx - width / 2 : right - width;
    context.fillStyle = hex(rgb(brand.plateColor));
    if (brand.plate === "circulo") {
      // Everything of the logo stays inside the disc.
      const disc = size * 1.12, inner = disc * .86, around = round ? inner : inner / Math.hypot(1, logo.height / logo.width), [w, h] = round ? [inner, inner] : sized(around, inner), x = left(disc);
      context.beginPath(); context.arc(x + disc / 2, cy, disc / 2, 0, 7); context.fill(); context.drawImage(logo, x + (disc - w) / 2, cy - h / 2, w, h);
    } else if (brand.plate === "quadrado") {
      const [w, h] = sized(size * 1.6, size * .78), pw = w + size * .3, ph = h + size * .3, x = left(pw);
      context.beginPath(); context.roundRect(x, cy - ph / 2, pw, ph, size * .16); context.fill(); context.drawImage(logo, x + (pw - w) / 2, cy - h / 2, w, h);
    } else { const [w, h] = sized(size * 1.6, size); context.drawImage(logo, left(w), cy - h / 2, w, h); }
  };
  const tag = (x: number, y: number, back: Rgb) => { context.font = bold(30); const w = context.measureText(subject).width + 56; context.fillStyle = hex(back); context.beginPath(); context.roundRect(x, y, w, 62, 31); context.fill(); context.fillStyle = readable(deep, back); context.textBaseline = "middle"; context.fillText(subject, x + 28, y + 33); return 62; };
  // Instagram covers the top and the bottom of the stories: no text there.
  const top = stories ? 250 : 64, bottom = stories ? 350 : 76;

  if (brand.model === "foto") {
    const base = mix(main, deep, .25), solid = hex(base), over = readable(WHITE, base);
    await frame(0, 0, width, height, 0, deep);
    const heading = fit(context, title, head, { width: 940, height: 440, max: 132, min: 56, ...HEAD }), below = subtitle ? fit(context, subtitle, sub, { width: 880, height: 156, max: 38, min: 28, ...SUB }) : null;
    const block = 62 + 30 + heading.height + (below ? 28 + below.height : 0), start = height - bottom - block, [r, g, b] = base.map(Math.round);
    const shade = context.createLinearGradient(0, start - 420, 0, height), part = (y: number) => Math.min(1, Math.max(0, (y - start + 420) / (height - start + 420)));
    shade.addColorStop(0, `rgba(${r},${g},${b},0)`); shade.addColorStop(part(start - 60), `rgba(${r},${g},${b},.62)`); shade.addColorStop(part(start + 110), `rgba(${r},${g},${b},.93)`); shade.addColorStop(part(start + 260), solid); shade.addColorStop(1, solid);
    context.fillStyle = shade; context.fillRect(0, start - 420, width, height - start + 420);
    const [dr, dg, db] = deep.map(Math.round), roof = context.createLinearGradient(0, 0, 0, 380); roof.addColorStop(0, `rgba(${dr},${dg},${db},.5)`); roof.addColorStop(1, `rgba(${dr},${dg},${db},0)`); context.fillStyle = roof; context.fillRect(0, 0, width, 380);
    mark(935, top + 75, 150, 1010); tag(70, start, bright);
    write(context, heading, head, HEAD, 70, start + 92, over); if (below) write(context, below, sub, SUB, 70, start + 92 + heading.height + 28, over);
  } else if (brand.model === "quadro") {
    context.fillStyle = hex(main); context.fillRect(0, 0, width, height);
    const room = stories ? 420 : 470, heading = fit(context, title, head, { width: 940, height: room - 210, max: 124, min: 50, ...HEAD }), below = subtitle ? fit(context, subtitle, sub, { width: 900, height: 150, max: stories ? 38 : 35, min: 26, ...SUB }) : null;
    const block = 52 + 62 + 38 + heading.height + (below ? 26 + below.height : 0), photoHeight = Math.min(stories ? 860 : 740, height - top - bottom - block);
    await frame(64, top, 952, photoHeight, 56, deep);
    const cy = top + photoHeight, over = readable(WHITE, main);
    if (logo && round && brand.plate !== "quadrado") { context.fillStyle = hex(main); context.beginPath(); context.arc(860, cy, 123, 0, 7); context.fill(); mark(860, cy, 210); } else mark(860, cy, 170, 960);
    let y = cy + 52; tag(70, y, detail); y += 100;
    write(context, heading, head, HEAD, 70, y, readable(bright, main)); if (below) write(context, below, sub, SUB, 70, y + heading.height + 26, over);
  } else {
    const back = bright, ink = readable(deep, back), heading = fit(context, title, head, { width: 940, height: stories ? 560 : 500, max: stories ? 188 : 168, min: 60, line: .94, spacing: -.025 });
    context.fillStyle = hex(back); context.fillRect(0, 0, width, height);
    context.font = bold(34); context.fillStyle = readable(main, back, [deep]); context.textBaseline = "alphabetic"; context.fillText(subject, 70, top + 34);
    write(context, heading, head, { line: .94, spacing: -.025 }, 70, top + 66, ink);
    const line = top + 66 + heading.height + 70; await frame(0, line, width, height - line, [90, 90, 0, 0], main);
    const tall = logo ? logo.height / logo.width : 1, band = Math.min(830, 1040 - (!logo ? 0 : brand.plate === "circulo" ? 168 : Math.min(240, 150 / tall) + (brand.plate === "quadrado" ? 45 : 0)) - 36);
    const below = subtitle ? fit(context, subtitle, bold, { width: band - 130, height: 190, max: 36, min: 26, ...SUB }) : null, base = height - bottom;
    if (below) { const h = below.height + 74; context.fillStyle = hex(main); context.beginPath(); context.roundRect(0, base - h, band, h, [0, 44, 44, 0]); context.fill(); write(context, below, bold, SUB, 70, base - h + 37, readable(WHITE, main)); }
    mark(953, base - 85, 150, 1040);
  }
  return element;
}
/** Without the empty margin many logo files bring around the drawing. */
async function trimmed(logo: ImageBitmap): Promise<ImageBitmap> {
  const scale = Math.min(1, 400 / Math.max(logo.width, logo.height)), w = Math.max(1, Math.round(logo.width * scale)), h = Math.max(1, Math.round(logo.height * scale)), small = document.createElement("canvas"); small.width = w; small.height = h;
  const context = small.getContext("2d", { willReadFrequently: true }); if (!context) return logo;
  context.drawImage(logo, 0, 0, w, h); const data = context.getImageData(0, 0, w, h).data; let left = w, right = -1, top = h, bottom = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 24) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  if (right < left || right - left > w - 4 && bottom - top > h - 4) return logo;
  return createImageBitmap(logo, Math.floor(left / scale), Math.floor(top / scale), Math.max(1, Math.min(logo.width, Math.ceil((right - left + 1) / scale))), Math.max(1, Math.min(logo.height, Math.ceil((bottom - top + 1) / scale))));
}
/** A disc or a square with everything inside a circle. */
function isRound(logo: ImageBitmap): boolean {
  const ratio = logo.width / logo.height; if (ratio < .92 || ratio > 1.08) return false;
  const small = document.createElement("canvas"); small.width = small.height = 40; const context = small.getContext("2d", { willReadFrequently: true }); if (!context) return false;
  context.drawImage(logo, 0, 0, 40, 40); const data = context.getImageData(0, 0, 40, 40).data; let inside = 0, filled = 0, corners = 0;
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) { const far = Math.hypot(x - 19.5, y - 19.5), solid = data[(y * 40 + x) * 4 + 3] > 128; if (far < 17) { inside++; if (solid) filled++; } else if (far > 21.5 && solid) corners++; }
  return filled / inside > .85 && corners < 20;
}

export const cardFile = (title: string, format: CardFormat) => `${format === "feed" ? "FEED" : "STORIES"} ${title.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "noticia"}.png`;
export async function downloadCard(news: CardNews, brand: CardBrand, format: CardFormat): Promise<void> {
  const blob = await new Promise<Blob | null>((done, stop) => { void renderCard(news, brand, format).then(element => element.toBlob(done, "image/png"), stop); });
  if (!blob) throw new Error("card_not_ready");
  const address = URL.createObjectURL(blob), link = document.createElement("a"); link.href = address; link.download = cardFile(news.titulo, format); document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(address), 30_000);
}
