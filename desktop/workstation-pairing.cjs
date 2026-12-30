const { randomBytes, randomUUID, X509Certificate } = require("node:crypto");
const { readFile, writeFile, rename, unlink } = require("node:fs/promises");
const { privateAddress, discoverLocalServer } = require("./lan-discovery.cjs");
const { pinnedProgramFetch, privateProgramTls } = require("./local-program-tls.cjs");

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const slug = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const keyPattern = /^[A-Za-z0-9_-]{43}$/;

function certificatePem(value) {
  if (typeof value !== "string" || value.length > 16_384 ||
      !/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/s.test(value.trim())) {
    throw Error("invalid_station_certificate");
  }
  new X509Certificate(value);
  return value.trim();
}

function validateProfile(profile) {
  if (!profile || !keyPattern.test(profile.deviceKey ?? "") || !Number.isInteger(profile.port) ||
      profile.port < 1024 || profile.port > 65535) throw Error("invalid_pairing_profile");
  // A computer authorized from outside may still not know the principal's certificate: it only works by the internet.
  if (profile.certificate !== undefined || !profile.online) certificatePem(profile.certificate);
  if (profile.online !== undefined && !/^[a-z0-9.:-]{3,120}$/.test(profile.online)) throw Error("invalid_pairing_profile");
  if (profile.address !== undefined && !privateAddress(profile.address)) throw Error("invalid_pairing_profile");
  if (profile.status === "pending" && keyPattern.test(profile.invite ?? "")) return profile;
  if (profile.status === "rejected") return profile;
  if (profile.status === "paired" && uuid.test(profile.tenant ?? "") &&
      uuid.test(profile.sourceOwner ?? "") && slug.test(profile.slug ?? "")) return profile;
  throw Error("invalid_pairing_profile");
}

function createWorkstationPairing({ filename, encryption, discover = discoverLocalServer, transport = pinnedProgramFetch }) {
  let inFlight = false;
  const recoveryFile = `${filename}.recovery`;
  async function load(path = filename) {
    const bytes = await readFile(path).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!bytes) return null;
    if (bytes.length > 64 * 1024) throw Error("invalid_pairing_profile");
    return validateProfile(JSON.parse(encryption.decryptString(bytes)));
  }

  async function save(profile, path = filename) {
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, encryption.encryptString(JSON.stringify(profile)), { flag: "wx", mode: 0o600, flush: true });
      await rename(temporary, path);
    } finally {
      await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
  }

  async function pendingAttempt() {
    const active = await load();
    if (active?.status !== "paired") return active;
    const recovery = await load(recoveryFile);
    return recovery?.deviceKey === active.deviceKey ? null : recovery;
  }

  return {
    load: () => load(),
    async remove() {
      for (const path of [filename, recoveryFile]) await unlink(path).catch(error => { if (error.code !== "ENOENT") throw error; });
    },
    pendingAttempt,
    // A computer already accepted by the principal with e-mail and password (team-link.cjs).
    async adopt(profile) {
      if (inFlight) throw Error("workstation_pairing_in_progress");
      inFlight = true;
      try {
        if (profile?.status !== "paired" || profile.team !== undefined && !/^(?:locutor|recepcao|producao|comercial|opec|vmix|player)$/.test(profile.team)) throw Error("invalid_pairing_profile");
        await save(validateProfile({ ...profile, ...(profile.certificate ? { certificate: certificatePem(profile.certificate) } : {}) }));
        await unlink(recoveryFile).catch(() => {});
      } finally { inFlight = false; }
    },
    async pair({ invite, label, certificate, address, port = 8787, replacePrevious = false }) {
      if (inFlight) throw Error("workstation_pairing_in_progress");
      inFlight = true;
      try {
        if (!keyPattern.test(invite ?? "") || typeof label !== "string" || !label.trim() ||
            label.length > 120 || /[\p{Cc}\p{Cf}]/u.test(label)) throw Error("invalid_workstation_pairing");
        const pem = certificatePem(certificate);
        const active = await load();
        const recovering = active?.status === "paired";
        if (recovering && !replacePrevious) throw Error("workstation_already_paired");
        if (!recovering && replacePrevious) throw Error("workstation_recovery_unavailable");
        const attemptFile = recovering ? recoveryFile : filename;
        const previous = await pendingAttempt();
        // Without its answer the principal still accepts the same code; a new code starts a new attempt.
        if (previous?.status === "pending" && !address && (previous.invite !== invite || previous.certificate !== pem || previous.port !== port)) {
          throw Error("different_workstation_pairing_pending");
        }
        const resuming = previous?.status === "pending" && previous.invite === invite && previous.certificate === pem && previous.port === port;
        const profile = resuming ? previous : validateProfile({
          status: "pending", invite, label: label.trim(), certificate: pem, port, ...(address ? { address } : {}), deviceKey: randomBytes(32).toString("base64url"),
        });
        if (!resuming) await save(profile, attemptFile);
        const ca = Buffer.from(pem);
        const origin = address ? new URL(`https://${address}:${port}/`) : await discover({ ca, port });
        if (!origin || origin.protocol !== "https:" || !privateAddress(origin.hostname) || Number(origin.port) !== port) {
          throw Error("local_station_not_discovered");
        }
        const tls = privateProgramTls(origin, { HOUSEMIX_PROGRAMS_LAN_APPROVED: "true", HOUSEMIX_PROGRAMS_LAN_CERT_PEM: pem });
        const response = await transport(tls)(new URL("/v1/devices/enroll", origin), {
          method: "POST", signal: AbortSignal.timeout(7000), headers: { "content-type": "application/json" },
          body: JSON.stringify({ enrollment_token: invite, device_key: profile.deviceKey, label: profile.label }),
        });
        if (!response.ok) {
          if (response.status === 401 || response.status === 409) await save({
            status: "rejected", certificate: pem, port, deviceKey: profile.deviceKey,
          }, attemptFile);
          throw Error("workstation_pairing_refused");
        }
        const { device } = await response.json();
        if (device?.device_role !== "workstation") throw Error("invalid_workstation_pairing_receipt");
        const paired = validateProfile({
          status: "paired", certificate: pem, port, ...(address ? { address } : {}), deviceKey: profile.deviceKey,
          tenant: device.tenant_id, sourceOwner: device.source_owner_id, slug: device.tenant_slug,
        });
        if (recovering && (paired.tenant !== active.tenant || paired.sourceOwner !== active.sourceOwner ||
            paired.slug !== active.slug)) {
          await save({ status: "rejected", certificate: pem, port, deviceKey: profile.deviceKey }, attemptFile);
          throw Error("workstation_recovery_station_mismatch");
        }
        await save(paired);
        if (recovering) await unlink(recoveryFile).catch(() => {});
        return { slug: paired.slug };
      } finally {
        inFlight = false;
      }
    },
  };
}

function workstationEnvironment(profile, env) {
  if (profile?.status !== "paired") return env;
  // The address of the link; if the principal changes it, the pinned discovery finds the new one.
  const origin = profile.address ? `https://${profile.address}:${profile.port}/` : undefined;
  return {
    ...env,
    HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_OWNER_ID: profile.tenant,
    HOUSEMIX_PROGRAMS_DEVICE_KEY: profile.deviceKey, HOUSEMIX_PROGRAMS_API_URL: origin,
    HOUSEMIX_PROGRAMS_LAN_APPROVED: "true", HOUSEMIX_PROGRAMS_LAN_PORT: String(profile.port),
    HOUSEMIX_PROGRAMS_LAN_CERT_PEM: profile.certificate, HOUSEMIX_PROGRAMS_LAN_CERT_FILE: undefined,
    HOUSEMIX_ENABLE_LOCAL_MUSIC: "true", HOUSEMIX_MUSIC_OPERATIONAL_APPROVED: "true", HOUSEMIX_MUSIC_API_URL: origin,
    HOUSEMIX_MUSIC_TENANT_ID: profile.tenant, HOUSEMIX_MUSIC_DEVICE_KEY: profile.deviceKey,
    HOUSEMIX_MUSIC_LAN_APPROVED: "true", HOUSEMIX_MUSIC_LAN_PORT: String(profile.port),
    HOUSEMIX_MUSIC_LAN_CERT_PEM: profile.certificate, HOUSEMIX_MUSIC_LAN_CERT_FILE: undefined,
    HOUSEMIX_MUSIC_SOURCE_OWNER_ID: profile.sourceOwner, HOUSEMIX_MUSIC_STATION_SLUG: profile.slug,
  };
}

module.exports = { createWorkstationPairing, workstationEnvironment };
