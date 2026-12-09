import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, unlink, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backupProgramJournal } from "../program-backup.mjs";

test("encrypted journal resumes in order and rejects altered or foreign archives", async () => {
  const directory = await mkdtemp(join(tmpdir(), "housemix-backup-test-"));
  const key = randomBytes(32);
  const tenantId = randomUUID();
  const pages = new Map([
    ["0", { events: [{ sequence: "1", data: { nome: "Synthetic private payload" } }], cursor: "1", has_more: true }],
    ["1", { events: [{ sequence: "2" }], cursor: "2", has_more: false }],
    ["2", { events: [], cursor: "2", has_more: false }],
  ]);
  const calls = [];
  const options = { directory, key, tenantId, loadPage: async after => { calls.push(after); return pages.get(after); } };
  try {
    assert.deepEqual(await backupProgramJournal({ ...options, maxPages: 1 }), { cursor: "1", addedPages: 1, hasMore: true });
    assert.deepEqual(await backupProgramJournal(options), { cursor: "2", addedPages: 1, hasMore: false });
    assert.deepEqual(await backupProgramJournal(options), { cursor: "2", addedPages: 0, hasMore: false });
    assert.deepEqual(calls, ["0", "1", "2"]);
    await assert.rejects(backupProgramJournal({ ...options, tenantId: randomUUID() }));
    const [first] = (await readdir(directory)).sort();
    const path = join(directory, first);
    const content = await readFile(path);
    assert.equal(content.includes("Synthetic private payload"), false);
    content[content.length - 1] ^= 1;
    await writeFile(path, content);
    await assert.rejects(backupProgramJournal(options));
    assert.deepEqual(calls, ["0", "1", "2"]);
  } finally {
    key.fill(0);
    for (const name of await readdir(directory)) await unlink(join(directory, name));
    await rmdir(directory);
  }
});
