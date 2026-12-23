"use strict";
const { createHash } = require("node:crypto");

// Plan A definitive activation stays disabled for every account, whatever the
// app version. Enabling it requires a reviewed code change: either this
// constant or the allow list below, never a version number, an environment
// variable or a renderer flag.
const PLAN_A_ACTIVATION_ENABLED = false;
const DISABLED_MESSAGE = "Ativação definitiva desabilitada nesta versão.";

// Station owners allowed to activate Plan A, as SHA-256 of the lower-case
// e-mail (no client e-mail ships in the installer). The e-mail compared here
// is the one confirmed by the cloud token during activation, never a value
// sent by the renderer.
// 1.0.116: empty for every station. Copying the data to this computer is open
// to all; the final switch waits for the return to the internet and for the
// cloud upload of local changes, which are not in this version.
const PLAN_A_ALLOWED_OWNERS = Object.freeze([]);
const FINAL_SWITCH_LOCKED_MESSAGE = "Mudança final: em breve. Sua internet está normal e não há nada para fazer aqui.";

const ownerDigest = email => createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex");
function createAllowList(digests, enabled = false) {
  return email => enabled || typeof email === "string" && email.includes("@") && digests.includes(ownerDigest(email));
}
const planAActivationAllowedFor = createAllowList(PLAN_A_ALLOWED_OWNERS, PLAN_A_ACTIVATION_ENABLED);

// Whether any station at all may make the final switch (schedule, reminder, activate).
const finalSwitchReleased = () => PLAN_A_ACTIVATION_ENABLED || PLAN_A_ALLOWED_OWNERS.length > 0;

// First check in the IPC handler, before the identity is known: "activate" is
// refused outright when no owner can ever be allowed.
// 1.0.118: the emergency package (Supabase unavailable) opens the final switch to every station;
// the activation service still asks the person to confirm it in a native dialog.
function assertStationActivationRequest(action, args) {
  if (action === "activate" && args?.package === true) return;
  if ((action === "activate" || action === "schedule") && !finalSwitchReleased()) throw new Error(DISABLED_MESSAGE);
}

// Without an identity only the preparatory steps pass; "activate" must be
// checked again with the confirmed e-mail (station-activation.cjs).
function assertStationActivationAllowed(action, identity) {
  if (action === "activate" && !planAActivationAllowedFor(identity?.email)) throw new Error(DISABLED_MESSAGE);
}

module.exports = { assertStationActivationRequest, assertStationActivationAllowed, planAActivationAllowedFor, finalSwitchReleased, createAllowList, ownerDigest, PLAN_A_ACTIVATION_ENABLED, PLAN_A_ALLOWED_OWNERS, DISABLED_MESSAGE, FINAL_SWITCH_LOCKED_MESSAGE };
