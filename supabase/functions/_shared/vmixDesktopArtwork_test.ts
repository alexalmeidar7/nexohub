import { createArtistArtworkLookup, preferredDesktopArtwork } from "./vmixDesktopArtwork.ts";

Deno.test("only explicitly sized public artwork can replace the Desktop PNG download", () => {
  const allowed = "https://e-cdns-images.dzcdn.net/images/artist/hash/1000x1000-000000-80-0-0.jpg";
  if (preferredDesktopArtwork(allowed) !== allowed) throw new Error("Deezer public JPEG rejected");
  for (const url of [allowed + "?secret=1", allowed.replace("1000x1000", "2400x2400"),
    allowed.replace("dzcdn.net", "example.invalid"), allowed.replace(".jpg", ".png")]) {
    if (preferredDesktopArtwork(url)) throw new Error("An invalid candidate was accepted");
  }
});

Deno.test("concurrent public artist lookups reuse success and retry empty results", async () => {
  let requests = 0;
  let time = 0;
  const lookup = createArtistArtworkLookup(async () => ++requests === 1 ? "" : "https://art.invalid/artist.jpg", () => time);
  if (await lookup("Artist")) throw new Error("Expected first result to fail");
  const [a, b] = await Promise.all([lookup("Artist"), lookup("artist")]);
  if (!a || a !== b || await lookup("Artist") !== a || requests !== 2) throw new Error("Artist requests were not reused");
  time = 30 * 60_000 + 1;
  await lookup("Artist");
  if (Number(requests) !== 3) throw new Error("Artist cache failed to expire");
});
