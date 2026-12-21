const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const lock = require("./plan-a-activation-lock.cjs");
const digest = email => crypto.createHash("sha256").update(email).digest("hex");

test("a ativação definitiva continua bloqueada para quem não está na lista, sem depender de versão", () => {
  const { assertStationActivationAllowed, PLAN_A_ACTIVATION_ENABLED, DISABLED_MESSAGE } = lock;
  assert.equal(PLAN_A_ACTIVATION_ENABLED, false);
  assert.throws(() => assertStationActivationAllowed("activate"), { message: DISABLED_MESSAGE });
  assert.throws(() => assertStationActivationAllowed("activate", { email: "outra@example.invalid" }), { message: DISABLED_MESSAGE });
  for (const action of ["status", "prepare", "import", "lan", "database", "media"]) {
    assert.doesNotThrow(() => assertStationActivationAllowed(action), action);
  }
});

test("a lista de permissão guarda só hashes e compara o e-mail normalizado", () => {
  // A única entrada é a conta titular da Interativa FM, guardada como SHA-256.
  assert.equal(lock.PLAN_A_ALLOWED_OWNERS.length, 1);
  assert.match(lock.PLAN_A_ALLOWED_OWNERS[0], /^[0-9a-f]{64}$/);
  const source = fs.readFileSync(path.join(__dirname, "plan-a-activation-lock.cjs"), "utf8");
  assert.doesNotMatch(source, /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, "nenhum e-mail em texto no instalador");
  const allowed = lock.createAllowList([digest("titular@example.invalid")]);
  assert.equal(allowed("titular@example.invalid"), true);
  assert.equal(allowed("  Titular@Example.INVALID "), true);
  for (const email of [undefined, "", "outra@example.invalid", "titular"]) assert.equal(allowed(email), false, String(email));
  assert.equal(lock.createAllowList([], true)("qualquer@example.invalid"), true);
  assert.equal(lock.planAActivationAllowedFor("titular@example.invalid"), false);
});

test("o IPC de ativação do main.cjs aplica a trava antes de qualquer outra etapa e não compara versões", () => {
  const source = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8");
  const start = source.indexOf('ipcMain.handle("housemix:station-activation"');
  assert.ok(start >= 0, "handler de ativação ausente");
  const end = source.indexOf("ipcMain.handle(", start + 1);
  const handler = source.slice(start, end);
  const body = handler.slice(handler.indexOf("{") + 1).trim();
  assert.match(body, /^assertStationActivationRequest\(action\);/, "a trava deve ser a primeira instrução do handler");
  assert.doesNotMatch(handler, /getVersion\s*\(/, "a trava não pode depender de app.getVersion()");
  assert.match(source, /require\("\.\/plan-a-activation-lock\.cjs"\)/);
  assert.doesNotMatch(source, /action\s*===\s*"activate"[^\n]*getVersion/);
  // A conferência por conta usa o e-mail confirmado pelo token, dentro da ativação.
  const activation = fs.readFileSync(path.join(__dirname, "station-activation.cjs"), "utf8");
  assert.match(activation, /ensure\(allowed\(identityData\.email\),"locked"\)/);
});
