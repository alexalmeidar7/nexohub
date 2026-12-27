"use strict";
// Links a secondary House Mix (S1, S2…) to the principal with one code: the single-use invite, the principal's
// address and its public certificate. The code carries no password and no data; it expires in 15 minutes.
const { X509Certificate } = require("node:crypto");
const { networkInterfaces } = require("node:os");
const { execFile } = require("node:child_process");
const { privateAddress } = require("./lan-discovery.cjs");
const { pinnedProgramFetch, privateProgramTls } = require("./local-program-tls.cjs");

const PORT = 8787;
function encodeLink({ invite, address, port = PORT, certificate }) {
  const der = new X509Certificate(certificate).raw.toString("base64url");
  const code = ["HMS1", invite, address.replaceAll(".", "-"), port, der].join(".");
  decodeLink(code);
  return code;
}
function decodeLink(value) {
  // Messengers and editors may break the long code into lines.
  const code = typeof value === "string" ? value.replace(/\s+/g, "") : "";
  const match = /^HMS1\.([A-Za-z0-9_-]{43})\.(\d{1,3}(?:-\d{1,3}){3})\.(\d{4,5})\.([A-Za-z0-9_-]{200,12000})$/.exec(code);
  const address = match?.[2].replaceAll("-", "."), port = Number(match?.[3]);
  if (!match || !privateAddress(address) || port < 1024 || port > 65535) throw Error("invalid_station_link");
  try {
    const der = Buffer.from(match[4], "base64url");
    const certificate = `-----BEGIN CERTIFICATE-----\n${der.toString("base64").match(/.{1,64}/g).join("\n")}\n-----END CERTIFICATE-----`;
    new X509Certificate(certificate);
    return { invite: match[1], address, port, certificate };
  } catch { throw Error("invalid_station_link"); }
}

const stationAddresses = (interfaces = networkInterfaces()) => Object.values(interfaces).flat()
  .filter(entry => entry && !entry.internal && entry.family === "IPv4" && privateAddress(entry.address)).map(entry => entry.address);

// The address where this principal is really answering for the station's network. Any answer proves it.
async function openAddress(certificate, { port = PORT, addresses = stationAddresses(), transport = pinnedProgramFetch } = {}) {
  const tried = await Promise.all(addresses.map(async address => {
    try {
      const origin = new URL(`https://${address}:${port}/`);
      const tls = privateProgramTls(origin, { HOUSEMIX_PROGRAMS_LAN_APPROVED: "true", HOUSEMIX_PROGRAMS_LAN_CERT_PEM: certificate });
      await transport(tls)(new URL("/v1/me", origin), { signal: AbortSignal.timeout(3000) });
      return address;
    } catch { return null; }
  }));
  return tried.find(Boolean) ?? null;
}
async function waitForAddress(certificate, { timeoutMs = 90_000, everyMs = 2000, ...options } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const address = await openAddress(certificate, options);
    if (address || Date.now() >= until) return address;
    await new Promise(resolve => setTimeout(resolve, everyMs));
  }
}

const powershell = script => new Promise((resolve, reject) => {
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64")], { windowsHide: true, timeout: 120_000 },
  (error, stdout) => error ? reject(error) : resolve(String(stdout)));
});
// Windows only opens the station's port on a "private" network. A public one (the Windows default) keeps it closed.
async function publicNetworks(run = powershell) {
  const text = await run("Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' } | ForEach-Object { $_.InterfaceIndex }");
  return text.split(/\s+/).filter(value => /^\d{1,6}$/.test(value)).map(Number);
}
// Asks for the Windows administrator permission; only the category of these networks changes.
async function makeNetworksPrivate(indexes, run = powershell) {
  if (!indexes.length || !indexes.every(Number.isInteger)) return;
  const inner = Buffer.from(`Set-NetConnectionProfile -InterfaceIndex ${indexes.join(",")} -NetworkCategory Private`, "utf16le").toString("base64");
  await run(`Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-EncodedCommand','${inner}' -ErrorAction Stop`);
}

module.exports = { encodeLink, decodeLink, stationAddresses, openAddress, waitForAddress, publicNetworks, makeNetworksPrivate };
