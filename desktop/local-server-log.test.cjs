const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createLocalServerLog } = require("./local-server-log.cjs");

test("server log keeps two small files and no secrets", t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "hm-log-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true })); // scratch folder created by this test
  const log = createLocalServerLog(folder, { limit: 200 });
  for (let i = 0; i < 20; i++) log.write(`host Npgsql Password=Segredo${i} postgres://hm:Segredo${i}@127.0.0.1:55433/db linha ${i}`);
  const files = fs.readdirSync(folder).sort();
  assert.deepEqual(files, ["local-server.log", "local-server.log.1"]);
  const text = files.map(name => fs.readFileSync(path.join(folder, name), "utf8")).join("");
  assert.doesNotMatch(text, /Segredo/);
  assert.ok(fs.statSync(path.join(folder, "local-server.log")).size < 600);
  assert.match(log.tail(1)[0], /linha 19$/);
});
