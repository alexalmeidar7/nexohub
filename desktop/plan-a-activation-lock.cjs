"use strict";

// Plan A definitive activation stays disabled in every build, whatever the
// app version. Enabling it requires a reviewed code change to this constant,
// never a version number, an environment variable or a renderer flag.
const PLAN_A_ACTIVATION_ENABLED = false;
const DISABLED_MESSAGE = "Ativação definitiva desabilitada nesta versão.";

function assertStationActivationAllowed(action) {
  if (action === "activate" && !PLAN_A_ACTIVATION_ENABLED) throw new Error(DISABLED_MESSAGE);
}

module.exports = { assertStationActivationAllowed, PLAN_A_ACTIVATION_ENABLED, DISABLED_MESSAGE };
