import { useEffect, useState } from "react";

/** Size of the art for a wall of TVs: Full HD in each one. */
export const wallArtSize = (cols: number, rows: number) => ({ width: cols * 1920, height: rows * 1080 });

/** How much of the wall the art takes, without stretching. `fits` is false when black strips appear. */
export function wallArtFit(cols: number, rows: number, art: { width: number; height: number } | null) {
  if (!art?.width || !art.height) return { x: 1, y: 1, fits: true };
  const wall = (cols * 16) / (rows * 9), ratio = art.width / art.height;
  if (Math.abs(ratio / wall - 1) < 0.015) return { x: 1, y: 1, fits: true };
  return { x: Math.min(1, ratio / wall), y: Math.min(1, wall / ratio), fits: false };
}

export function useArtSize(url: string) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    setSize(null);
    if (!url) return;
    let live = true;
    const image = new Image();
    image.onload = () => { if (live) setSize({ width: image.naturalWidth, height: image.naturalHeight }); };
    image.src = url;
    return () => { live = false; };
  }, [url]);
  return size;
}

/** TVs hung on the wall, each one 16:9 with its piece of the art. Only a preview: the vMix scene does not use it. */
export default function StudioTvWall({ cols, rows, imageUrl, gap = 7 }: { cols: number; rows: number; imageUrl: string; gap?: number }) {
  const { x, y } = wallArtFit(cols, rows, useArtSize(imageUrl));
  const space = Math.max(2, Math.min(gap, 40 / Math.max(cols, rows)));
  const tv = `min((100cqw - ${(cols - 1) * space}px) / ${cols}, (100cqh - ${(rows - 1) * space}px) / ${rows} * 16 / 9)`;
  return (
    <div className="grid h-full w-full place-items-center" style={{ containerType: "size" }} data-studio-wall>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, ${tv})`, gap: space }}>
        {Array.from({ length: rows * cols }, (_, i) => {
          const col = i % cols, row = Math.floor(i / cols);
          return (
            <div key={i} data-studio-tv className="relative overflow-hidden bg-[#0b0e14]"
              style={{ aspectRatio: "16 / 9", border: `${cols > 6 ? 1 : 3}px solid #0b0e14`, borderRadius: cols > 6 ? 2 : 5, boxShadow: "0 7px 14px rgba(10,37,64,.27)" }}>
              {imageUrl && <img src={imageUrl} alt="" draggable={false} className="pointer-events-none absolute max-w-none select-none"
                style={{ width: `${cols * x * 100}%`, height: `${rows * y * 100}%`, left: `${(cols * (1 - x) / 2 - col) * 100}%`, top: `${(rows * (1 - y) / 2 - row) * 100}%` }}/>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
