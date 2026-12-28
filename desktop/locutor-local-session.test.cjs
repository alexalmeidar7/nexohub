"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createLocutorLocalSession } = require("./locutor-local-session.cjs");

function station() {
  const signedOut = [];
  const profile = { slug: "radio-teste", sourceOwner: "station-owner" };
  const api = {
    session: async () => ({ token: "native-token", user: { role: "owner" } }),
    binding: async () => profile,
    logout: async token => signedOut.push(token),
    read: async token => {
      assert.equal(token, "native-token");
      return { programs: [], presenters: [] };
    },
    commercialList: async (_token, domain) => {
      if (domain === "citations") throw Error("commercial_import_required");
      return { rows: [] };
    },
    interactivity: async (token, value) => {
      assert.equal(token, "native-token");
      return { path: value.path };
    },
  };
  return { api, profile, signedOut };
}

test("Locutor grants only station-bound local reads and keeps credentials behind IPC", async () => {
  const { api, profile, signedOut } = station();
  let stopped = 0;
  const local = createLocutorLocalSession(api, profile, () => () => { stopped++; });
  await assert.rejects(local.run("snapshot"), /invalid_local_session/);
  // The way back in (resume) stays in the main process: locutor-main.cjs keeps it encrypted and never sends it on.
  const { resume, email, ...session } = await local.login({ resume: "volta" });
  assert.deepEqual(session, { slug: profile.slug, role: "operator" }); assert.equal(resume, "volta");
  assert.match(require("node:fs").readFileSync(require("node:path").join(__dirname, "locutor-main.cjs"), "utf8"), /const \{resume,email,\.\.\.safe\}=value;/);
  assert.deepEqual(await local.run("snapshot"), {
    programs: { programs: [], presenters: [] }, promotions: { rows: [] }, citations: null, promoScreen: { rows: [] },
  });
  await assert.rejects(local.run("commercial-save"), /invalid_locutor_local_operation/);
  await assert.rejects(local.run("interactivity", {method:"PUT", path:"/activities/id"}), /invalid_locutor_local_operation/);
  assert.deepEqual(await local.run("interactivity", {method:"GET", path:"/activities"}), {path:"/activities"});
  await local.logout();
  assert.deepEqual(signedOut, ["native-token"]);
  assert.equal(stopped, 1);
  await assert.rejects(local.run("snapshot"), /invalid_local_session/);
});

test("Locutor invalidates forged bindings and refuses data returned after logout", async () => {
  const { api, profile, signedOut } = station();
  const bound = createLocutorLocalSession({ ...api, binding: async () => ({ ...profile, sourceOwner: "other-station" }) }, profile);
  await assert.rejects(bound.login({}), /local_station_mismatch/);
  assert.deepEqual(signedOut, ["native-token"]);
  let finishRead;
  const wait = createLocutorLocalSession({ ...api, read: () => new Promise(resolve => { finishRead = resolve; }) }, profile);
  await wait.login({});
  const query = wait.run("snapshot");
  await wait.logout();
  finishRead({ programs: ["private"], presenters: [] });
  await assert.rejects(query, /invalid_local_session/);
});

test("Locutor shares media reads only within an active station session", async () => {
  const { api, profile } = station();
  let requests = 0;
  const local = createLocutorLocalSession({ ...api, media: async () => { requests++; return "data:image/png;base64,aW1hZ2U="; } }, profile);
  const hash = "a".repeat(64);
  await local.login({});
  await Promise.all([local.run("media", hash), local.run("media", hash)]);
  assert.equal(requests, 1);
  await local.run("media", hash);
  assert.equal(requests, 1);
  await local.logout();
  await local.login({});
  await local.run("media", hash);
  assert.equal(requests, 2);
});
