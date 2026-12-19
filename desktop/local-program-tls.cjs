const { readFileSync, statSync } = require("node:fs");
const { X509Certificate } = require("node:crypto");
const { checkServerIdentity } = require("node:tls");
const { request } = require("node:https");
const { isIP } = require("node:net");
const { managedStationHostname, privateAddress } = require("./lan-discovery.cjs");
const { authorityEpoch } = require("./authority-epoch.cjs");

function privateProgramTls(origin, env) {
  const host = origin?.hostname ?? "";
  const address = host.split(".").map(Number);
  const privateIp = isIP(host) === 4 && (address[0] === 10 ||
    address[0] === 172 && address[1] >= 16 && address[1] <= 31 ||
    address[0] === 192 && address[1] === 168);
  const loopback = isIP(host) === 4 && address[0] === 127;
  const approved = env.HOUSEMIX_PROGRAMS_LAN_APPROVED === "true";
  const file = env.HOUSEMIX_PROGRAMS_LAN_CERT_FILE;
  const pem = env.HOUSEMIX_PROGRAMS_LAN_CERT_PEM;
  if (origin && !privateIp && !(loopback && approved && (file || pem))) return null;
  if (!approved || (origin && origin.protocol !== "https:") || (!file && !pem)) {
    throw new Error("programs_lan_requires_pinned_tls");
  }
  if (!pem) {
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error("invalid_programs_lan_certificate");
  } else if (typeof pem !== "string" || pem.length > 16_384) throw new Error("invalid_programs_lan_certificate");
  const ca = pem ? Buffer.from(pem) : readFileSync(file);
  const certificate = new X509Certificate(ca);
  const fingerprint = certificate.fingerprint256;
  const stationHostname = managedStationHostname(certificate);
  return {
    ca, minVersion: "TLSv1.2", rejectUnauthorized: true,
    checkServerIdentity(host, cert) {
      if (cert.fingerprint256 !== fingerprint) return new Error("programs_lan_certificate_mismatch");
      const identity = stationHostname && privateAddress(host) ? stationHostname : host;
      return checkServerIdentity(identity, cert);
    },
  };
}

// A native, bounded, non-redirecting HTTPS transport; never weaken TLS to reconnect.
function pinnedProgramFetch(tls, tracker = authorityEpoch) {
  return (url, options = {}) => new Promise((resolve, reject) => {
    const req = request(url, {
      ...tls, method: options.method || "GET", headers: { ...tracker.headers(), ...options.headers }, signal: options.signal,
    }, res => {
      tracker.observe(res.headers);
      if (res.statusCode >= 300 && res.statusCode < 400) {
        res.destroy();
        reject(new Error("programs_lan_redirect_refused"));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on("data", chunk => {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) res.destroy(new Error("programs_lan_response_too_large"));
        else chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("end", () => {
        try {
          const status = res.statusCode;
          const body = [204, 205, 304].includes(status) ? null : Buffer.concat(chunks);
          resolve(new Response(body, { status, headers: res.headers }));
        } catch (error) { reject(error); }
      });
    });
    req.on("error", reject);
    req.end(options.body);
  });
}

module.exports = { privateProgramTls, pinnedProgramFetch };
