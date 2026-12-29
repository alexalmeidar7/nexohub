"use strict";
// First access of a team computer (Locutor, Recepção, Produção, Comercial, OPEC): e-mail and the short key of the
// station. It finds the principal in the station's network and only trusts it after it proves that it knows the same
// key over the certificate this computer is seeing. The key and the password never travel before that.
const https = require("node:https");
const { createSocket } = require("node:dgram");
const { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { networkInterfaces } = require("node:os");
const { privateAddress } = require("./lan-discovery.cjs");
const PORT = 8787, GROUP = "239.255.77.88";
const sha = value => createHash("sha256").update(value).digest("hex");
const mac = (secret, side, parts) => createHmac("sha256", secret).update(JSON.stringify([side, ...parts])).digest();
const normalizeKey = value => String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const isTeamKey = value => /^[2-9A-HJ-NP-Z]{8}$/.test(normalizeKey(value)) && String(value).trim().length <= 12;
const isTeamEmail = value => /^(?:locutor|recepcao|producao|comercial|opec|vmix|player)\.[a-z0-9]{1,63}@housemix\.net$/.test(String(value ?? "").trim().toLowerCase());
const derive = (key, salt) => new Promise((resolve, reject) => scrypt(normalizeKey(key), Buffer.from(salt, "hex"), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, value) => error ? reject(error) : resolve(value)));

// The certificate is not verified by an authority here: its fingerprint goes inside both proofs.
function post(address, port, path, body, { pinned, timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const text = JSON.stringify(body);
    const request = https.request({ host: address, port, path, method: "POST", agent: false, rejectUnauthorized: false, timeout, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(text) } }, response => {
      const raw = response.socket.getPeerCertificate(false)?.raw;
      let value = ""; response.setEncoding("utf8");
      response.on("data", part => { value += part; if (value.length > 16_384) request.destroy(new Error("team_answer_large")); });
      response.on("end", () => { let json = null; try { json = JSON.parse(value); } catch { /* not the House Mix */ } resolve({ status: response.statusCode, json, raw }); });
    });
    request.on("socket", socket => socket.once("secureConnect", () => { const raw = socket.getPeerCertificate(false)?.raw; if (pinned && (!raw || !raw.equals(pinned))) request.destroy(new Error("team_certificate_changed")); else request.end(text); }));
    request.on("timeout", () => request.destroy(new Error("team_timeout"))); request.on("error", reject);
  });
}
const ownAddresses = (interfaces = networkInterfaces()) => Object.values(interfaces).flat().filter(item => item && !item.internal && item.family === "IPv4" && privateAddress(item.address)).map(item => item.address);
function announced(port, wait = 1500) {
  return new Promise(resolve => {
    const found = new Set(), socket = createSocket("udp4"), nonce = randomBytes(32).toString("base64url"); let closed = false;
    const end = () => { if (closed) return; closed = true; clearTimeout(timer); try { socket.close(); } catch { /* closed */ } resolve([...found]); };
    const timer = setTimeout(end, wait);
    socket.on("error", end); socket.on("message", (_raw, remote) => { if (privateAddress(remote.address)) found.add(remote.address); });
    socket.bind(0, () => { if (closed) return; try { socket.setMulticastTTL(1); socket.send(`housemix-lan-1 ${nonce}`, port, GROUP); } catch { end(); } });
  });
}
// Routers often block the announcement: then every address of this computer's own network is tried.
async function neighbours(ask, addresses) {
  const list = [...new Set(addresses.flatMap(address => { const base = address.split(".").slice(0, 3).join("."); return Array.from({ length: 254 }, (_, n) => `${base}.${n + 1}`); }))], answers = [];
  let next = 0;
  await Promise.all(Array.from({ length: 48 }, async () => { while (next < list.length && !answers.length) { const address = list[next++]; const answer = await ask(address, 1200).catch(() => null); if (answer) answers.push(answer); } }));
  return answers;
}
async function joinTeam({ email: rawEmail, key, label, port = PORT, find = announced, addresses = ownAddresses() }) {
  const email = String(rawEmail ?? "").trim().toLowerCase();
  if (!isTeamEmail(email)) throw new Error("team_email");
  if (!isTeamKey(key)) throw new Error("team_key_format");
  const ask = async (address, timeout) => { const { status, json, raw } = await post(address, port, "/v1/team/hello", { email }, { timeout }); return status === 200 && raw && typeof json?.nonce === "string" && /^[0-9a-f]{32}$/.test(json.salt ?? "") ? { address, raw, ...json } : null; };
  let stations = (await Promise.all((await find(port)).map(address => ask(address).catch(() => null)))).filter(Boolean);
  if (!stations.length) stations = await neighbours(ask, addresses);
  if (!stations.length) throw new Error("team_not_found");
  let problem = "team_refused";
  for (const station of stations.slice(0, 4)) {
    const deviceKey = randomBytes(32).toString("base64url"), secret = await derive(key, station.salt);
    const parts = ["housemix-equipe-1", station.nonce, sha(station.raw), email, sha(deviceKey), label];
    const { status, json } = await post(station.address, port, "/v1/team/join", { email, label, nonce: station.nonce, device_key: deviceKey, proof: mac(secret, "computador", parts).toString("base64url") }, { pinned: station.raw, timeout: 15_000 });
    if (status !== 201) { if (json?.error === "team_locked") problem = "team_locked"; else if (json?.error === "workstation_station_not_ready") problem = "team_station_not_ready"; continue; }
    const { device, proof } = json ?? {}, expected = mac(secret, "principal", [...parts, device?.tenant, device?.sourceOwner, device?.slug]), given = Buffer.from(String(proof ?? ""), "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) { problem = "team_station_unproved"; continue; }
    return { status: "paired", certificate: `-----BEGIN CERTIFICATE-----\n${station.raw.toString("base64").match(/.{1,64}/g).join("\n")}\n-----END CERTIFICATE-----`, port, address: station.address,
      deviceKey, tenant: device.tenant, sourceOwner: device.sourceOwner, slug: device.slug, team: device.profile };
  }
  throw new Error(problem);
}
module.exports = { joinTeam, isTeamKey, isTeamEmail };
