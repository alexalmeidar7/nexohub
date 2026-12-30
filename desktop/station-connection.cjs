"use strict";
// The link of a separate program (Locutor, vMix Control, Player) with its station: first access with e-mail and
// password inside the station, or with the owner's authorization outside; then it opens by itself, by the station's network
// when it is there and by the internet when it is not.
const fs = require("node:fs"), path = require("node:path");
const { createWorkstationPairing, workstationEnvironment } = require("./workstation-pairing.cjs");
const { joinTeam, isTeamEmail } = require("./team-link.cjs");
const { createLocalProgramApi } = require("./local-program-api.cjs");
const { createStationRemote } = require("./station-remote.cjs");

function createStationConnection({ directory, encryption, label, sessionFile = "session.enc", profiles = null, stationEmail = false, join = joinTeam, remote = createStationRemote(), notify = () => {}, makeApi = createLocalProgramApi }) {
  const filename = path.join(directory, "workstation-pairing.enc"), rememberFile = path.join(directory, sessionFile);
  const ready = encryption.isEncryptionAvailable(), pairing = ready ? createWorkstationPairing({ filename, encryption }) : null;
  let profile = null, blocked = !ready && fs.existsSync(filename), busy = false, turn = 0, where = "none";
  const link = { base: () => profile?.online ? remote.base(profile.online) : null, origin: remote.origin, onRoute: next => { if (next !== where) { where = next; notify({ route: next }); } } };
  const remembered = () => { try { const value = JSON.parse(encryption.decryptString(fs.readFileSync(rememberFile))); return typeof value?.resume === "string" && value.tenant === profile?.tenant ? value : null; } catch { return null; } };
  const forget = () => fs.rmSync(rememberFile, { force: true });
  const remember = ({ resume, email }) => { if (typeof resume === "string") try { fs.writeFileSync(rememberFile, encryption.encryptString(JSON.stringify({ resume, email, tenant: profile.tenant }))); } catch { /* the password is asked next time */ } };
  async function load() {
    if (!pairing) return null;
    try { const value = await pairing.load(); profile = value?.status === "paired" ? value : null; } catch { blocked = true; }
    // Linked before this version: the address on the internet is learned by the e-mail.
    if (profile && !profile.online) void learnByEmail();
    return profile;
  }
  async function keep(host) { if (!profile || !remote.valid(host) || profile.online === host) return; const next = { ...profile, online: host }; await pairing.adopt(next); profile = next; }
  async function learnByEmail() { const email = remembered()?.email; if (!email) return; const hosts = await remote.find(email).catch(() => null); if (hosts?.length === 1) await keep(hosts[0]).catch(() => {}); }
  // One client for each part of the station: it keeps whether the station is in this network.
  const clients = new Map();
  const api = (domain = "programs") => {
    if (!profile) throw new Error("station_not_paired");
    const kept = clients.get(domain);
    if (kept?.key === profile.deviceKey) return kept.client;
    const client = makeApi(workstationEnvironment(profile, {}), fetch, domain, link);
    clients.set(domain, { key: profile.deviceKey, client });
    return client;
  };
  return {
    load, api, remembered, remember, forget, learnByEmail,
    get profile() { return profile; }, get blocked() { return blocked; }, get route() { return where; },
    canPair: () => Boolean(pairing) && !blocked,
    /** After signing in: the station tells its address on the internet, so this computer also works outside. */
    async learn(client, token) { try { const value = await client.team(token, { op: "link" }); if (value?.host) await keep(value.host); } catch { /* an older principal */ } },
    /** "network": linked, the password comes next. "internet": authorized and already signed in (open with the kept session). */
    async join({ email: raw, password }) {
      if (!pairing || blocked || busy) throw new Error("station_pairing_unavailable");
      const email = String(raw ?? "").trim().toLowerCase(), mine = ++turn;
      if (isTeamEmail(email) ? profiles && !profiles.includes(email.split(".")[0]) : !stationEmail || !/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error("team_email");
      busy = true;
      try {
        // The station's network first; when the principal is not in it, the internet.
        let inside = null;
        {
          try { const joined = await join({ email, password, label }); await pairing.adopt(joined); forget(); profile = await pairing.load(); return "network"; }
          catch (error) { if (!["team_not_found", "team_old_principal"].includes(error.message)) throw error; inside = error; }
        }
        let entry;
        try { entry = await remote.enter({ email, password, label, onWaiting: value => notify({ waiting: value }), cancelled: () => mine !== turn }); }
        catch (error) { if (inside.message === "team_old_principal" && ["remote_not_found", "remote_offline", "remote_unreachable"].includes(error.message)) throw inside; throw error; }
        const session = await remote.login(entry, { email, password });
        await pairing.adopt(await remote.link(entry, session.token)); profile = await pairing.load();
        remember({ resume: session.resume, email });
        return "internet";
      } finally { busy = false; notify({ waiting: null }); }
    },
    cancel() { turn++; },
    async remove() { if (!pairing || busy) throw new Error("station_pairing_unavailable"); forget(); await pairing.remove(); profile = null; blocked = false; },
  };
}
module.exports = { createStationConnection };
