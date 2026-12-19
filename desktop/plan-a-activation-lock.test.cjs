const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");

test("a ativação definitiva do Plano A fica bloqueada sem depender de versão", () => {
  const { assertStationActivationAllowed, PLAN_A_ACTIVATION_ENABLED, DISABLED_MESSAGE } = require("./plan-a-activation-lock.cjs");
  assert.equal(PLAN_A_ACTIVATION_ENABLED, false);
  assert.throws(() => assertStationActivationAllowed("activate"), { message: DISABLED_MESSAGE });
  for (const action of ["status", "prepare", "import", "lan", "database", "media"]) {
    assert.doesNotThrow(() => assertStationActivationAllowed(action), action);
  }
});

test("o IPC de ativação do main.cjs aplica a trava antes de qualquer outra etapa e não compara versões", () => {
  const source = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8");
  const start = source.indexOf('ipcMain.handle("housemix:station-activation"');
  assert.ok(start >= 0, "handler de ativação ausente");
  const end = source.indexOf("ipcMain.handle(", start + 1);
  const handler = source.slice(start, end);
  const body = handler.slice(handler.indexOf("{") + 1).trim();
  assert.match(body, /^assertStationActivationAllowed\(action\);/, "a trava deve ser a primeira instrução do handler");
  assert.doesNotMatch(handler, /getVersion\s*\(/, "a trava não pode depender de app.getVersion()");
  assert.match(source, /require\("\.\/plan-a-activation-lock\.cjs"\)/);
  // Nenhuma outra condição de versão para "activate" no processo principal.
  assert.doesNotMatch(source, /action\s*===\s*"activate"[^\n]*getVersion/);
});
