const { createSocket } = require("node:dgram");
const { createPrivateKey, randomBytes, sign, verify, X509Certificate } = require("node:crypto");
const { isIPv4 } = require("node:net");

const group = "239.255.77.88";
const version = "housemix-lan-1";
const noncePattern = /^[A-Za-z0-9_-]{43}$/;
const pending = new Map();
const discovered = new Map();

function privateAddress(address) {
  if (!isIPv4(address)) return false;
  const [a, b] = address.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function signatureAlgorithm(key) {
  return key.asymmetricKeyType === "ed25519" || key.asymmetricKeyType === "ed448" ? null : "sha256";
}

// Managed identities deliberately use a stable private DNS label. The DNS
// label is never resolved: it is used only with the pinned certificate.
function managedStationHostname(certificate) {
  const name = /^DNS:(housemix-[a-f0-9]{32}\.invalid)$/.exec(certificate.subjectAltName ?? "")?.[1];
  return name && certificate.checkHost(name) === name ? name : undefined;
}

function signAdvertisement({ nonce, address, port }, key) {
  const payload = [version, nonce, address, port];
  return JSON.stringify([payload, sign(signatureAlgorithm(key), Buffer.from(JSON.stringify(payload)), key).toString("base64url")]);
}

function verifyAdvertisement(raw, { nonce, peer, port, certificate }) {
  try {
    if (raw.length > 1300 || !privateAddress(peer) || !(certificate.checkIP(peer) || managedStationHostname(certificate)) ||
        Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) <= Date.now()) return null;
    const [payload, proof] = JSON.parse(raw.toString());
    if (!Array.isArray(payload) || payload.length !== 4 || payload[0] !== version ||
        payload[1] !== nonce || payload[2] !== peer || payload[3] !== port ||
        typeof proof !== "string" || !/^[A-Za-z0-9_-]{1,1024}$/.test(proof)) return null;
    const key = certificate.publicKey;
    if (!verify(signatureAlgorithm(key), Buffer.from(JSON.stringify(payload)), key, Buffer.from(proof, "base64url"))) return null;
    return new URL(`https://${peer}:${port}/`);
  } catch {
    return null;
  }
}

function advertiseLocalServer({ host, port, allows, key, onError = () => {} }) {
  const privateKey = createPrivateKey(key);
  const socket = createSocket({ type: "udp4", reuseAddr: true });
  let minute = 0, responses = 0, stopped = false;
  const close = () => {
    if (stopped) return;
    stopped = true;
    try { socket.close(); } catch {}
  };
  socket.on("error", () => { close(); onError(); });
  socket.on("message", (raw, remote) => {
    if (raw.length > 96 || !allows(remote.address)) return;
    const [protocol, nonce, extra] = raw.toString().split(" ");
    if (protocol !== version || !noncePattern.test(nonce ?? "") || extra !== undefined) return;
    const now = Math.floor(Date.now() / 60_000);
    if (minute !== now) { minute = now; responses = 0; }
    if (responses++ >= 32) return;
    try {
      socket.send(signAdvertisement({ nonce, address: host, port }, privateKey), remote.port, remote.address);
    } catch {
      close();
      onError();
    }
  });
  socket.bind(port, () => {
    if (stopped) return;
    try { socket.addMembership(group, host); socket.unref(); }
    catch { close(); onError(); }
  });
  return close;
}

function discoverLocalServer({ ca, port }) {
  const certificate = new X509Certificate(ca);
  const key = `${certificate.fingerprint256}:${port}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const result = new Promise(resolve => {
    const nonce = randomBytes(32).toString("base64url");
    const socket = createSocket("udp4");
    let settled = false;
    const stop = url => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { socket.close(); } catch {}
      resolve(url);
    };
    const timeout = setTimeout(() => stop(null), 850);
    socket.on("error", () => stop(null));
    socket.on("message", (raw, remote) => {
      const url = verifyAdvertisement(raw, { nonce, peer: remote.address, port, certificate });
      if (url) stop(url);
    });
    socket.bind(0, () => {
      if (settled) return;
      try {
        socket.setMulticastTTL(1);
        socket.send(`${version} ${nonce}`, port, group);
      } catch { stop(null); }
    });
  });
  pending.set(key, result);
  void result.then(url => {
    pending.delete(key);
    if (!url) return;
    if (discovered.size >= 32) discovered.delete(discovered.keys().next().value);
    discovered.set(key, { url, expiresAt: Date.now() + 12 * 3600_000 });
  }, () => pending.delete(key));
  return result;
}

function lastDiscoveredServer({ ca, port }) {
  const key = `${new X509Certificate(ca).fingerprint256}:${port}`;
  const entry = discovered.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry.url;
  discovered.delete(key);
  return null;
}

module.exports = { advertiseLocalServer, discoverLocalServer, lastDiscoveredServer, managedStationHostname, privateAddress, signAdvertisement, verifyAdvertisement };
