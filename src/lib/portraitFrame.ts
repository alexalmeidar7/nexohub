export type Frame = { left: number; top: number; width: number };
type Box = { x: number; y: number; w: number; h: number };
/**
 * Where to put the photo of a presenter so that it is as large as possible and the face is always whole. The frame begins at the
 * top of the head and never cuts the sides of the person; what does not fit is cut at the bottom. All in parts of the picture.
 * `ratio` is width / height of the place on screen; `image` is width / height of the picture. Returns percentages of the place.
 */
export function portraitFrame(person: Box, image: number, ratio: number, cutOut: boolean): Frame {
  // In units of the picture's height.
  const w = person.w * image, h = person.h, x = person.x * image;
  // A wide person (open arms) is taller than the picture has: free space above, standing on the bottom edge.
  let height = cutOut ? Math.max(w / ratio, h * .42) : Math.min(h, w / ratio);
  const air = cutOut ? height * .035 : 0; height += air;
  // A photo with a background fills the place; a cut out one may leave free space at its sides.
  const width = height * ratio, left = x + w / 2 - width / 2, top = cutOut ? Math.min(person.y - air, person.y + h - height) : person.y;
  return { left: -left / width * 100, top: -top / height * 100, width: image / width * 100 };
}
const known = new Map<string, Promise<{ person: Box; image: number; cutOut: boolean } | null>>();
/** The part of the picture that has something drawn. Without permission to read it (another site), the whole picture. */
export function readPerson(src: string) {
  if (!known.has(src)) known.set(src, new Promise(resolve => {
    const img = new Image();
    img.onerror = () => { known.delete(src); resolve(null); };
    img.onload = () => {
      const image = img.naturalWidth / img.naturalHeight, whole = { person: { x: 0, y: 0, w: 1, h: 1 }, image, cutOut: false };
      try {
        const H = 200, W = Math.max(1, Math.round(H * image)), canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
        const pen = canvas.getContext("2d", { willReadFrequently: true }); if (!pen) return resolve(whole);
        pen.drawImage(img, 0, 0, W, H); const data = pen.getImageData(0, 0, W, H).data;
        let x0 = W, x1 = -1, y0 = H, y1 = -1, clear = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (data[(y * W + x) * 4 + 3] < 60) { clear++; continue; } if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        resolve(x1 < 0 || clear < W * H * .04 ? whole : { person: { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H }, image, cutOut: true });
      } catch { resolve(whole); }
    };
    img.src = src;
  }));
  return known.get(src)!;
}
