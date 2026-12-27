const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const link = require("./station-link.cjs");
const { createWorkstationPairing, workstationEnvironment } = require("./workstation-pairing.cjs");

function certificate(t) {
  const dir = mkdtempSync(join(tmpdir(), "housemix-link-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const host = "housemix-" + "a1".repeat(16) + ".invalid";
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k"), "-out", join(dir, "c"), "-days", "2",
    "-subj", "/CN=" + host, "-addext", "subjectAltName=DNS:" + host], { stdio: "ignore" });
  return { pem: readFileSync(join(dir, "c"), "utf8"), dir };
}
test("one code carries the invite, the address and the certificate, even broken into lines", t => {
  const { pem } = certificate(t), invite = "i".repeat(43);
  const code = link.encodeLink({ invite, address: "192.168.1.20", certificate: pem });
  const read = link.decodeLink("  " + code.match(/.{1,70}/g).join("\r\n") + "\n");
  assert.equal(read.invite, invite);
  assert.equal(read.address, "192.168.1.20");
  assert.equal(read.port, 8787);
  assert.equal(read.certificate.replace(/\s/g, ""), pem.replace(/\s/g, ""));
  for (const bad of ["", null, code.slice(0, 300), code.replace("192-168", "8-8"), code.replace("HMS1", "HMS2")])
    assert.throws(() => link.decodeLink(bad), /invalid_station_link/);
});
test("a new code replaces an attempt that never got an answer, and the link can be undone", async t => {
  const { pem, dir } = certificate(t);
  let answer = () => { throw Object.assign(Error("offline"), { code: "ECONNREFUSED" }); };
  const pairing = createWorkstationPairing({ filename: join(dir, "p.enc"), encryption: { encryptString: Buffer.from, decryptString: String },
    transport: () => async (url, options) => answer(url, options) });
  const input = { label: "LIVE1", certificate: pem, address: "192.168.1.20" };
  await assert.rejects(pairing.pair({ ...input, invite: "a".repeat(43) }), /offline/);
  const ids = { tenant_id: "11111111-1111-1111-1111-111111111111", source_owner_id: "22222222-2222-2222-2222-222222222222" };
  answer = async url => { assert.equal(url.href, "https://192.168.1.20:8787/v1/devices/enroll");
    return Response.json({ device: { device_role: "workstation", ...ids, tenant_slug: "radio" } }); };
  await pairing.pair({ ...input, invite: "b".repeat(43) });
  const env = workstationEnvironment(await pairing.load(), {});
  assert.equal(env.HOUSEMIX_PROGRAMS_API_URL, "https://192.168.1.20:8787/");
  assert.equal(env.HOUSEMIX_MUSIC_API_URL, "https://192.168.1.20:8787/");
  await pairing.remove();
  assert.equal(await pairing.load(), null);
});
test("only the category of the public networks is changed", async () => {
  assert.deepEqual(await link.publicNetworks(async () => "12\r\n7\r\n"), [12, 7]);
  let script = "";
  await link.makeNetworksPrivate([12, 7], async value => { script = value; });
  const inner = Buffer.from(/'-EncodedCommand','([^']+)'/.exec(script)[1], "base64").toString("utf16le");
  assert.equal(inner, "Set-NetConnectionProfile -InterfaceIndex 12,7 -NetworkCategory Private");
});
