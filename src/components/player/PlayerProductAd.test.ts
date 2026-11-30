import { expect, it } from "vitest";
import { selectProductAd } from "./PlayerProductAd";
import type { Campaign, CampaignMedia } from "./tv/OttCommercialHomeBanner";

const sale: CampaignMedia = {
  placement: "product", productType: "sale", song: "Canção da manhã", artist: "Artista",
  url: "https://fixture.invalid/product.png", link: "https://fixture.invalid/buy", clickable: true,
};
const link: CampaignMedia = {
  ...sale, productType: "link", url: "", linkLine2: "Leia mais", link: "https://fixture.invalid/read",
};
const campaign: Campaign = {
  id: "campaign", start_date: "2026-11-29", end_date: "2026-11-30", program_ids: ["program"], media: [sale],
};

it("matches the current song and artist within the campaign period and selected program", () => {
  expect(selectProductAd([campaign], "2026-11-30", "program", "  CANÇÃO  DA MANHÃ ", "artista")).toBe(sale);
  expect(selectProductAd([campaign], "2026-12-01", "program", sale.song, sale.artist)).toBeUndefined();
  expect(selectProductAd([campaign], "2026-11-30", "another-program", sale.song, sale.artist)).toBeUndefined();
  expect(selectProductAd([campaign], "2026-11-30", "program", sale.song, "another artist")).toBeUndefined();
});

it("accepts a link campaign without an uploaded image and rejects non-HTTP links", () => {
  expect(selectProductAd([{ ...campaign, media: [link] }], "2026-11-30", "program", link.song, link.artist)).toBe(link);
  expect(selectProductAd([{ ...campaign, media: [{ ...link, link: "javascript:alert(1)" }] }], "2026-11-30", "program", link.song, link.artist)).toBeUndefined();
});
