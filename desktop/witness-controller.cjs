// Wires the standby witness into a paired workstation. The encrypted state
// file keeps the standby profile learned from A, the highest epoch seen and,
// after a takeover, which server this workstation must use.
const { readFile, writeFile, rename, unlink } = require("node:fs/promises");
const { randomUUID, X509Certificate } = require("node:crypto");
const { privateProgramTls, pinnedProgramFetch } = require("./local-program-tls.cjs");
const { discoverLocalServer, lastDiscoveredServer, privateAddress } = require("./lan-discovery.cjs");
const { authorityEpoch } = require("./authority-epoch.cjs");
const { createStandbyWitness } = require("./standby-witness.cjs");

function validStandby(value) {
  try {
    if (!value || typeof value.certificate !== "string" || value.certificate.length > 16_384) return null;
    new X509Certificate(value.certificate);
    const url = new URL(value.url);
    if (url.protocol !== "https:" || !privateAddress(url.hostname)) return null;
    if (!Number.isInteger(value.apiPort) || value.apiPort < 1024 || value.apiPort > 65535) return null;
    return { certificate: value.certificate, url: url.href, apiPort: value.apiPort };
  } catch { return null; }
}

function createWitnessController({ filename, encryption, tracker = authorityEpoch }) {
  let state = { standby: null, activeServer: "primary", epoch: null, takeover: null };
  async function load() {
    const bytes = await readFile(filename).catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
    if (!bytes || bytes.length > 128 * 1024) return state;
    const parsed = JSON.parse(encryption.decryptString(bytes));
    state = {
      standby: validStandby(parsed.standby),
      activeServer: parsed.activeServer === "standby" ? "standby" : "primary",
      epoch: parsed.epoch ?? null, takeover: parsed.takeover ?? null,
    };
    tracker.restore(state);
    return state;
  }
  async function save() {
    const temporary = `${filename}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, encryption.encryptString(JSON.stringify({ ...state, ...tracker.snapshot() })), { flag: "wx", mode: 0o600, flush: true });
      await rename(temporary, filename);
    } finally {
      await unlink(temporary).catch(() => {});
    }
  }
  // After a takeover the workstation points at the standby's regular API.
  function effectiveProfile(profile) {
    if (state.activeServer !== "standby" || !state.standby) return profile;
    return { ...profile, certificate: state.standby.certificate, port: state.standby.apiPort };
  }
  function start(profile, { onTakeover }) {
    if (state.activeServer === "standby") return () => {};
    const primaryTls = privateProgramTls(null, { HOUSEMIX_PROGRAMS_LAN_APPROVED: "true", HOUSEMIX_PROGRAMS_LAN_CERT_PEM: profile.certificate });
    const primaryFetch = pinnedProgramFetch(primaryTls, tracker);
    const auth = { authorization: `Bearer ${profile.deviceKey}` };
    const discovery = { ca: Buffer.from(profile.certificate), port: profile.port };
    const primaryOrigin = async () => lastDiscoveredServer(discovery) || discoverLocalServer(discovery);
    const refreshStandby = async () => {
      const origin = await primaryOrigin();
      if (!origin) return;
      const response = await primaryFetch(new URL("/v1/authority/standby", origin), { headers: auth, signal: AbortSignal.timeout(5000) });
      const standby = response.status === 200 ? validStandby(await response.json()) : null;
      if (standby && JSON.stringify(standby) !== JSON.stringify(state.standby)) { state.standby = standby; await save(); }
    };
    let witness, timer;
    const ensureWitness = () => {
      if (witness || !state.standby) return;
      const url = new URL(state.standby.url);
      const standbyTls = privateProgramTls(url, { HOUSEMIX_PROGRAMS_LAN_APPROVED: "true", HOUSEMIX_PROGRAMS_LAN_CERT_PEM: state.standby.certificate });
      witness = createStandbyWitness({
        tracker, deviceKey: profile.deviceKey, standbyUrl: url, standbyFetch: pinnedProgramFetch(standbyTls, tracker),
        probePrimary: async () => {
          const origin = await primaryOrigin();
          if (!origin) return false;
          const response = await primaryFetch(new URL("/health", origin), { signal: AbortSignal.timeout(3000) });
          return response.status === 200;
        },
        onTakeover: async result => {
          state.activeServer = "standby";
          await save();
          await onTakeover(result);
        },
      });
      witness.start();
    };
    refreshStandby().catch(() => {}).finally(ensureWitness);
    timer = setInterval(() => { refreshStandby().catch(() => {}).finally(ensureWitness); }, 10 * 60_000);
    timer.unref?.();
    return () => { clearInterval(timer); witness?.stop(); };
  }
  return { load, save, effectiveProfile, start, get state() { return state; } };
}

module.exports = { createWitnessController, validStandby };
