const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { openLocalJournalReplica } = require("./local-journal-replica.cjs");

const encryption = { encryptString: value => Buffer.from(value), decryptString: value => value.toString() };
const page = n => ({ cursor: String(n), events: [{ sequence: String(n), id: n }] });

test("overlapping consumers serialize writes to the same persisted replica", async t => {
  const directory = await mkdtemp(join(tmpdir(), "hm-replica-race-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "programs");
  const open = scope => openLocalJournalReplica(file, encryption, { scope, applyEvent: (rows, event) => [...rows, event.id] });
  const a = open("station-a"), b = open("station-a");
  await a.installSnapshot({ cursor: "0", rows: [] });
  await Promise.all([a.applyPage(page(1)), b.applyPage(page(2))]);
  assert.deepEqual(await open("station-a").read(), { scope: "station-a", cursor: "2", rows: [1, 2] });
  const newest = a.applyPage(page(3));
  const stale = b.installSnapshot({ cursor: "2", rows: [1, 2] });
  await newest;
  await assert.rejects(stale, /stale_journal_snapshot/);
  await b.applyPage(page(2));
  assert.deepEqual(await a.read(), { scope: "station-a", cursor: "3", rows: [1, 2, 3] });
  await assert.rejects(open("station-b").read(), /invalid_journal_replica/);
  await assert.rejects(a.installSnapshot({ cursor: "9223372036854775808", rows: [] }), /invalid_journal_sequence/);
  assert.equal((await a.read()).cursor, "3");
});
