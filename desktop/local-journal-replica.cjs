const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function sequence(value) {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,18})$/.test(value)) {
    throw new Error("invalid_journal_sequence");
  }
  return BigInt(value);
}

// Each replica owns a dedicated file under the application's userData directory.
// Store rows and cursor together so a crash cannot acknowledge unapplied changes.
function openLocalJournalReplica(filename, encryption, { scope, applyEvent }) {
  let pending = Promise.resolve();
  const ordered = (run) => {
    const result = pending.then(run);
    pending = result.catch(() => {});
    return result;
  };

  async function load() {
    let bytes;
    try {
      bytes = await fs.readFile(filename);
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
    const state = JSON.parse(encryption.decryptString(bytes));
    if (state.scope !== scope || !Array.isArray(state.rows)) throw new Error("invalid_journal_replica");
    sequence(state.cursor);
    return state;
  }

  async function save(cursor, rows) {
    const state = { scope, cursor, rows };
    const bytes = encryption.encryptString(JSON.stringify(state));
    await fs.mkdir(path.dirname(filename), { recursive: true });
    const temp = `${filename}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temp, bytes, { flag: "wx", mode: 0o600, flush: true });
      await fs.rename(temp, filename);
    } finally {
      await fs.unlink(temp).catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    return state;
  }

  return {
    read: () => ordered(load),
    installSnapshot: (snapshot) => ordered(async () => {
      const current = await load();
      const next = sequence(snapshot.cursor);
      if (!Array.isArray(snapshot.rows)) throw new Error("invalid_journal_snapshot");
      if (current && next < sequence(current.cursor)) throw new Error("stale_journal_snapshot");
      return save(snapshot.cursor, snapshot.rows);
    }),
    applyPage: (page) => ordered(async () => {
      const current = await load();
      if (!current) throw new Error("journal_snapshot_required");
      const end = sequence(page.cursor);
      if (!Array.isArray(page.events) || !page.events.length || page.events.length > 50) {
        throw new Error("invalid_journal_page");
      }
      const start = end - BigInt(page.events.length) + 1n;
      if (start <= 0n || page.events.some((event, index) => sequence(event.sequence) !== start + BigInt(index))) {
        throw new Error("journal_sequence_gap");
      }
      const cursor = sequence(current.cursor);
      if (start > cursor + 1n) throw new Error("journal_sequence_gap");
      if (end <= cursor) return { cursor: page.cursor };
      let rows = current.rows;
      for (const event of page.events) {
        if (sequence(event.sequence) > cursor) rows = applyEvent(rows, event);
      }
      await save(page.cursor, rows);
      return { cursor: page.cursor };
    }),
  };
}

module.exports = { openLocalJournalReplica };
