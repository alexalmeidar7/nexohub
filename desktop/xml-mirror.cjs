"use strict";
const fs = require("node:fs");
const path = require("node:path");

/**
 * The renderer mirrors the XML of a known station into a second folder named
 * after its full name (positivafm -> positivafm991, see writeBoth). The main
 * process does not receive that mapping, so for the local publisher it
 * follows the folder the renderer already created: exactly one sibling
 * `<slug><2-4 digits>` with an `xmls` folder, and only for slugs ending in fm or am.
 */
async function findXmlMirror(root, slug, {readdir = fs.promises.readdir, stat = fs.promises.stat} = {}) {
  if (typeof slug !== "string" || !/^[a-z0-9]+(?:fm|am)$/.test(slug)) return null;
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

module.exports = {findXmlMirror};
