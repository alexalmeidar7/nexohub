import test from "node:test";
import assert from "node:assert/strict";
import { renderBroadcastXml } from "../broadcast-routes.mjs";
import { renderGeralXml } from "../vmix-xml.mjs";
test("the company logo reaches broadcast.xml and geral.xml", () => {
  const sha = "a".repeat(64), logo = `/__housemix_program_media/${sha}`;
  assert.match(renderBroadcastXml({ config: {}, programs: [], presenters: [], logos: [], stationLogo: logo }), new RegExp(`<empresa_logo>/v1/programs/media/${sha}</empresa_logo>`));
  assert.match(renderBroadcastXml({ config: {}, programs: [], presenters: [], logos: [] }), /<empresa_logo><\/empresa_logo>/);
  assert.match(renderGeralXml({ slug: "r", stationName: "R", stationLogo: logo }), new RegExp(`<estacao_logo_url>[^<]*${sha}`));
});
