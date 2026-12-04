type DesktopLogoCache = Pick<NonNullable<Window["houseMixDesktop"]>, "getCachedImageFileUrl" | "cacheImageFileUrl">;

/** A sponsor XML is only publishable when its PNG is available on this device.
 * A cache miss is not an instruction to remove the sponsor image. */
export async function prepareDesktopLogosXml(xml: string, slug: string, desktop: DesktopLogoCache): Promise<string> {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const sponsor = doc.querySelector("estudio > programa_no_ar > patrocinador");
  const logo = sponsor?.querySelector("logo_url");
  const source = logo?.textContent?.trim() || "";
  if (doc.querySelector("parsererror") || !sponsor || !logo || !source || !/^https?:\/\//i.test(source)) {
    throw new Error("Feed de logos sem URL de imagem válida");
  }
  const isLocalPng = (value: string | null): value is string =>
    Boolean(value && /^file:\/\/[^?#]+\.png$/i.test(value));
  const cached = await desktop.getCachedImageFileUrl(source, "logos", slug).catch(() => null);
  const local = isLocalPng(cached) ? cached : await desktop.cacheImageFileUrl(source, "logos", slug).catch(() => null);
  if (!isLocalPng(local)) throw new Error("PNG do patrocinador ainda não disponível no cache local");
  logo.textContent = local;
  return new XMLSerializer().serializeToString(doc);
}
