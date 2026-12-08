import { expect, it, vi } from "vitest";
import { localizeXmlImageUrls } from "./desktopLocalXml";

const png = "https://project.supabase.co/storage/v1/object/public/xml-files/vmix-live/11111111-1111-4111-8111-111111111111/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png";
const source = "https://e-cdns-images.dzcdn.net/images/artist/ab/1000x1000-000000-80-0-0.jpg";
const xml = `<vmix_live><musica><artista_imagem hmd-source="${source}">${png}</artista_imagem></musica></vmix_live>`;

it("fetches the provider artwork first and keeps the XML's local PNG contract", async () => {
  const desktop = {
    getCachedImageFileUrl: vi.fn().mockResolvedValue(null),
    cacheImageFileUrl: vi.fn().mockResolvedValue("file:///vMix/art.png"),
  };
  const result = await localizeXmlImageUrls(xml, "station", desktop, false, undefined, false, true);
  expect(result).toBe("<vmix_live><musica><artista_imagem>file:///vMix/art.png</artista_imagem></musica></vmix_live>");
  expect(desktop.cacheImageFileUrl.mock.calls).toEqual([[source, "artista_imagem", "station"]]);
});

it("falls back to the published PNG if the provider artwork cannot be used", async () => {
  const desktop = {
    getCachedImageFileUrl: vi.fn().mockResolvedValue(null),
    cacheImageFileUrl: vi.fn().mockResolvedValueOnce(null).mockResolvedValue("file:///vMix/fallback.png"),
  };
  expect(await localizeXmlImageUrls(xml, "station", desktop, false, undefined, false, true))
    .toContain("file:///vMix/fallback.png");
  expect(desktop.cacheImageFileUrl.mock.calls.map(([url]) => url)).toEqual([source, png]);
});

it("reuses a previously cached public PNG without a network request", async () => {
  const desktop = {
    getCachedImageFileUrl: vi.fn().mockResolvedValue("file:///vMix/old.png"),
    cacheImageFileUrl: vi.fn(),
  };
  expect(await localizeXmlImageUrls(xml, "station", desktop, false, undefined, false, true)).toContain("file:///vMix/old.png");
  expect(desktop.cacheImageFileUrl).not.toHaveBeenCalled();
});
