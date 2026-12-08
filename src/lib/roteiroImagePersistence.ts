/** Keep failed image sources in the saved roteiro, but never send unverified artwork to XML. */
export type RoteiroImageFields = { imagemUrl: string; imagemOriginalUrl?: string; imagemPngPendente?: boolean };
export function imageForRoteiroSave<T extends RoteiroImageFields>(item: T, prepared: ReadonlyMap<string, string>, failed: ReadonlySet<string>): T {
  const source = (item.imagemUrl || "").trim();
  if (!source) return item;
  if (failed.has(source)) {
    return { ...item, imagemUrl: "", imagemOriginalUrl: source, imagemPngPendente: true };
  }
  const png = prepared.get(source);
  if (!png) return item;
  return { ...item, imagemUrl: png, imagemOriginalUrl: item.imagemOriginalUrl || (png !== source ? source : undefined), imagemPngPendente: false };
}
export function restorePendingRoteiroImage<T extends RoteiroImageFields>(item: T): T {
  if (!item.imagemPngPendente || item.imagemUrl || !item.imagemOriginalUrl) return item;
  return { ...item, imagemUrl: item.imagemOriginalUrl };
}
