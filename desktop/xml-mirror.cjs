"use strict";
const fs = require("node:fs");
const path = require("node:path");

/**
 * Stations whose XML is also written to a second folder named after the full
 * station name (positivafm -> positivafm991, see writeBoth in the renderer).
 * Every other station, the Interativa included, has a single output folder.
 * The official build reads this list too (vite-plugins/privateStationData.ts).
 */
const XML_MIRROR_SLUGS = Object.freeze(["positivafm"]);

/**
 * The main process does not receive the renderer's mapping, so for the local
 * publisher it follows the folder the renderer already created: exactly one
 * sibling `<slug><2-4 digits>` with an `xmls` folder, only for listed stations.
 */
async function findXmlMirror(root, slug, {readdir = fs.promises.readdir, stat = fs.promises.stat} = {}) {
  if (typeof slug !== "string" || !XML_MIRROR_SLUGS.includes(slug)) return null;
  const pattern = new RegExp("^" + slug + "\\d{2,4}$");
  let entries;
  try { entries = await readdir(root, {withFileTypes: true}); } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  const found = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !pattern.test(entry.name)) continue;
    try {
      if ((await stat(path.join(root, entry.name, "xmls"))).isDirectory()) found.push(entry.name);
    } catch (error) { if (error?.code !== "ENOENT") throw error; }
  }
  return found.length === 1 ? found[0] : null;
}

module.exports = {findXmlMirror, XML_MIRROR_SLUGS};
