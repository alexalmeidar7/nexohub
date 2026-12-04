import { describe, expect, it } from "vitest";
import { linkBioImageCandidates } from "./linkBioImages";
import { makeLinkBioDefaults } from "./linkBio";
describe("Link Bio artwork and colors", () => {
  it("resolves actual legacy sponsor mapping", () => {
    const old = "https://zzjfzxxvxbspbdkodoix.supabase.co/storage/v1/object/public/comercial/cec89227-31b7-4937-8bd2-8c83b50538c0/logos/1784753158850-khjzhamzjon.png";
    expect(linkBioImageCandidates(old)).toEqual(["/storage/comercial/logos/fujioka.png", old]);
  });
  it("accepts registered local artwork and safe raster data without guessing a brand", () => {
    expect(linkBioImageCandidates("/storage/comercial/logos/other.png")).toEqual(["/storage/comercial/logos/other.png"]);
    expect(linkBioImageCandidates("data:image/png;base64,AAAA")).toEqual(["data:image/png;base64,AAAA"]);
    expect(linkBioImageCandidates("javascript:alert(1)")).toEqual([]);
    expect(linkBioImageCandidates("//example.com/a.png")).toEqual([]);
    expect(linkBioImageCandidates("data:image/svg+xml,bad")).toEqual([]);
  });
  it("preserves defaults for existing stations", () => {
    expect(makeLinkBioDefaults("station")).toMatchObject({background_middle:"#330000",button_text_color:"#ffffff",icon_background_color:"#270000",icon_color:"#ffffff"});
  });
});
