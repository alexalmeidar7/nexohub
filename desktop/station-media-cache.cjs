"use strict";
// Station images are stored by their content (sha256), so a copy never gets old. A secondary reads each one over the
// network once and keeps it on its disk; requests share one short queue, so a full gallery never times out.
const crypto = require("node:crypto");
const fsp = require("node:fs/promises");
const path = require("node:path");

const pattern = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/;
const permanent = /program_media_missing|invalid_local_session|invalid_media_reference|invalid_device_credentials/;
function createStationMediaCache({ read, directory = null, concurrency = 4, attempts = 3, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  const inFlight = new Map(), queue = [];
  let running = 0;
  const next = () => {
    while (running < concurrency && queue.length) {
      running++;
      const job = queue.shift();
      void job().finally(() => { running--; next(); });
    }
  };
  const file = sha => path.join(directory, sha);
  async function fromDisk(sha) {
    if (!directory) return null;
    try {
      const raw = await fsp.readFile(file(sha)), cut = raw.indexOf(10);
      const mime = raw.subarray(0, cut).toString("latin1"), content = raw.subarray(cut + 1);
      if (cut < 3 || cut > 60 || crypto.createHash("sha256").update(content).digest("hex") !== sha) throw new Error("damaged");
      return `data:${mime};base64,${content.toString("base64")}`;
    } catch (error) {
      if (error?.code !== "ENOENT") await fsp.rm(file(sha), { force: true }).catch(() => {});
      return null;
    }
  }
  async function toDisk(sha, value) {
    const match = directory && pattern.exec(value);
    if (!match) return;
    const temporary = `${file(sha)}.${crypto.randomUUID()}.tmp`;
    try {
      await fsp.mkdir(directory, { recursive: true });
      await fsp.writeFile(temporary, Buffer.concat([Buffer.from(match[1] + "\n", "latin1"), Buffer.from(match[2], "base64")]));
      await fsp.rename(temporary, file(sha));
    } catch { await fsp.rm(temporary, { force: true }).catch(() => {}); } // A full disk never hides the image.
  }
  return function media(token, sha) {
    if (typeof sha !== "string" || !/^[a-f0-9]{64}$/.test(sha)) return Promise.reject(new Error("invalid_media_reference"));
    const known = inFlight.get(sha);
    if (known) return known;
    const work = (async () => {
      const saved = await fromDisk(sha);
      if (saved) return saved;
      const value = await new Promise((resolve, reject) => {
        queue.push(async () => {
          for (let attempt = 1; ; attempt++) {
            try { resolve(await read(token, sha)); return; }
            catch (error) {
              if (attempt >= attempts || permanent.test(error?.message ?? "")) { reject(error); return; }
              await wait(500 * attempt);
            }
          }
        });
        next();
      });
      await toDisk(sha, value);
      return value;
    })();
    inFlight.set(sha, work);
    const done = () => { if (inFlight.get(sha) === work) inFlight.delete(sha); };
    work.then(done, done);
    return work;
  };
}
module.exports = { createStationMediaCache };
