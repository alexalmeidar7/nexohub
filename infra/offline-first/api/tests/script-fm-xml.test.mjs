import test from "node:test";
import assert from "node:assert/strict";
import { fmScriptXml } from "../script-fm-xml.mjs";
import policy from "../../../../desktop/xml-replica-policy.cjs";

test("FM export uses the permanent feed contract and escapes text for both XML and HTML", () => {
  const timestamp = "2026-12-10T01:00:00.000Z";
  const script = { studio: "Estúdio Principal", program: "FM & Notícias", text: "A <script>\nB", airDate: "2026-12-09", airTime: "13:00" };
  const xml = fmScriptXml(script, timestamp);
  assert.equal(policy.validReplicaXml("roteiro.xml", xml), true);
  assert.match(xml, /<programa>FM &amp; Notícias<\/programa>/);
  assert.match(xml, /<roteiro_texto>A &lt;script&gt;\nB<\/roteiro_texto>/);
  assert.match(xml, /<conteudo_html>&lt;p&gt;A &amp;lt;script&amp;gt;&lt;\/p&gt;/);
  assert.match(xml, /<hora>13:00<\/hora>/);
  assert.equal(fmScriptXml({ ...script, airDate: "2026-12-10" }, timestamp), null);
  assert.equal(fmScriptXml({ ...script, studio: "Podcast FM" }, timestamp), null);
  assert.equal(fmScriptXml({ ...script, inactive: true }, timestamp), null);
});
