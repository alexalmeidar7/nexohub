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
//   Interativa FM (titular).
const PLAN_A_ALLOWED_OWNERS = Object.freeze([
  "071ecc0a7403eb505da52750e22e416e2672134b64868cd83a4f5030e824e278",
]);

const ownerDigest = email => createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex");
function createAllowList(digests, enabled = false) {
  return email => enabled || typeof email === "string" && email.includes("@") && digests.includes(ownerDigest(email));
}
const planAActivationAllowedFor = createAllowList(PLAN_A_ALLOWED_OWNERS, PLAN_A_ACTIVATION_ENABLED);

// First check in the IPC handler, before the identity is known: "activate" is
// refused outright when no owner can ever be allowed.
function assertStationActivationRequest(action) {
  if (action === "activate" && !PLAN_A_ACTIVATION_ENABLED && PLAN_A_ALLOWED_OWNERS.length === 0) throw new Error(DISABLED_MESSAGE);
}

// Without an identity only the preparatory steps pass; "activate" must be
// checked again with the confirmed e-mail (station-activation.cjs).
function assertStationActivationAllowed(action, identity) {
  if (action === "activate" && !planAActivationAllowedFor(identity?.email)) throw new Error(DISABLED_MESSAGE);
}

module.exports = { assertStationActivationRequest, assertStationActivationAllowed, planAActivationAllowedFor, createAllowList, ownerDigest, PLAN_A_ACTIVATION_ENABLED, PLAN_A_ALLOWED_OWNERS, DISABLED_MESSAGE };
