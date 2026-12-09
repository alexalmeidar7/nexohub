type DesktopImageFileCache = Pick<NonNullable<Window["houseMixDesktop"]>, "cacheImageFileUrl" | "getCachedImageFileUrl">;

const XML_URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
const XML_LEAF_PATTERN = /<([a-z_][\w:.-]*)\b[^>]*>([^<>]*)<\/\1>/gi;
const IMAGE_TAG_PATTERN = /logo|foto|imagem|image|thumb|capa|banner|background|fundo|ico|icon|artist_img/i;
const IMAGE_EXTENSION_PATTERN = /\.(?:png|jpe?g|webp|gif|avif|svg|bmp|tiff?)$/i;

function decodeXmlUrl(value: string) {
  return value.replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}

const VMIX_SOURCE_ATTR = /\s+hmd-source="([^"]*)"/gi;

function extractVmixSource(xml: string) {
  const alternatives = new Map<string, string>();
  const cleaned = xml.replace(/<(capa|artista_imagem)(\s+hmd-source="([^"]*)")>([^<>]*)<\/\1>/gi,
    (_match, tag: string, _attribute: string, origin: string, png: string) => {
      try {
        const source = new URL(decodeXmlUrl(origin));
        const published = new URL(decodeXmlUrl(png));
        if (source.protocol === "https:" && !source.search && !source.hash && !source.port &&
            !source.username && !source.password &&
            (source.hostname.endsWith(".mzstatic.com") || source.hostname.endsWith(".dzcdn.net")) &&
            /\.(?:jpe?g|webp)$/i.test(source.pathname) && published.protocol === "https:" &&
            published.hostname.endsWith(".supabase.co") &&
            /^\/storage\/v1\/object\/public\/xml-files\/vmix-live\/[a-f0-9-]{36}\/[a-f0-9]{32}\.png$/i.test(published.pathname)) {
          alternatives.set(png, source.href);
        }
      } catch { /* The public XML URL remains the fallback. */ }
      return `<${tag}>${png}</${tag}>`;
    });
  return { xml: cleaned.replace(VMIX_SOURCE_ATTR, ""), alternatives };
}

function collectXmlImageUrls(xml: string) {
  const images = new Map<string, { url: string; hint: string }>();
  for (const match of xml.matchAll(XML_LEAF_PATTERN)) {
    const tag = match[1];
    const value = match[2];
    for (const urlMatch of value.matchAll(XML_URL_PATTERN)) {
      const rawUrl = urlMatch[0];
      const url = decodeXmlUrl(rawUrl);
      let hasImageExtension = false;
      try { hasImageExtension = IMAGE_EXTENSION_PATTERN.test(new URL(url).pathname); } catch { /* Ignore invalid URLs. */ }
      if (IMAGE_TAG_PATTERN.test(tag) || hasImageExtension) images.set(rawUrl, { url, hint: tag });
    }
  }
  return images;
}

/** Replaces XML image URLs with file:// URLs for files cached under House Mix Desktop. */
export async function localizeXmlImageUrls(
  xml: string,
  slug: string,
  desktop: DesktopImageFileCache,
  cacheOnly = false,
  fallbacks?: Record<string, string> | Promise<Record<string, string>>,
  requireAllImages = false,
  preferVmixArtwork = false,
) {
  const prepared = preferVmixArtwork ? extractVmixSource(xml) : null;
  const sourceXml = prepared?.xml ?? xml;
  const images = collectXmlImageUrls(sourceXml);
  const entries = [...images.entries()];
  const replacements = new Map<string, string>();
  let index = 0;
  const worker = async () => {
    while (true) {
      const entry = entries[index++];
      if (!entry) return;
      const [rawUrl, image] = entry;
      const resolveImage = cacheOnly ? desktop.getCachedImageFileUrl : desktop.cacheImageFileUrl;
      const preferred = prepared?.alternatives.get(rawUrl);
      let localUrl = preferred
        ? await desktop.getCachedImageFileUrl(image.url, image.hint, slug).catch(() => null)
        : null;
      if (!localUrl && preferred) localUrl = await resolveImage(preferred, image.hint, slug).catch(() => null);
      if (!localUrl && (!cacheOnly || !preferred)) localUrl = await resolveImage(image.url, image.hint, slug).catch(() => null);
      if (!localUrl && fallbacks) {
        const localFallbacks = await fallbacks;
        localUrl = localFallbacks[image.hint] || null;
      }
      // Never leave an XML image pointing to the cloud while running offline.
      replacements.set(rawUrl, localUrl || "");
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, entries.length) }, worker));
  if (requireAllImages && [...replacements.values()].some(url => !url)) throw new Error("XML artwork not yet cached");
  return sourceXml.replace(XML_URL_PATTERN, (url) => replacements.has(url) ? replacements.get(url)! : url);
}
