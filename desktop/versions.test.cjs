const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { EventEmitter } = require("node:events");
const versions = require("./versions.cjs");
test("lists the kept installers, pauses the updates and calls the installer as the update does", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "versoes-")); t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const name of ["House-Mix-Desktop-1.0.99-Setup.exe", "House-Mix-Desktop-1.0.133-Setup.exe", "House-Mix-Desktop-1.0.134-Setup.exe.parte", "outro.exe"]) fs.writeFileSync(path.join(dir, name), Buffer.alloc(1_000_001));
  fs.writeFileSync(path.join(dir, "House-Mix-Desktop-1.0.135-Setup.exe"), "cortado");
  assert.deepEqual(versions.stored(dir).map(v => v.version), ["1.0.133", "1.0.99"]); assert.deepEqual(versions.stored(dir + "x"), []);
  assert.equal(versions.fileOf(dir, "../1.0.133"), null); assert.ok(versions.fileOf(dir, "1.0.99"));
  assert.equal(versions.paused(dir), false); versions.setPaused(dir, true); assert.equal(versions.paused(dir), true); versions.setPaused(dir, false); assert.equal(versions.paused(dir), false);
  const calls = [], spawnProcess = (...call) => { calls.push(call); const child = new EventEmitter(); child.unref = () => {}; setImmediate(() => child.emit("spawn")); return child; };
  await versions.runInstaller("a.exe", { resources: dir, spawnProcess }); fs.writeFileSync(path.join(dir, "elevate.exe"), ""); await versions.runInstaller("a.exe", { resources: dir, spawnProcess });
  assert.deepEqual(calls.map(c => [path.basename(c[0]), c[1]]), [["a.exe", ["--updated", "/S", "--force-run"]], ["elevate.exe", ["a.exe", "--updated", "/S", "--force-run"]]]);
});
