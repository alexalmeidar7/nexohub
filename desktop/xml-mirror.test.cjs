"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {findXmlMirror} = require("./xml-mirror.cjs");

test("the local publisher follows the mirror folder the renderer created", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hmd-mirror-"));
  try {
    const folder = (name, xmls = true) => fs.mkdirSync(path.join(root, name, ...(xmls ? ["xmls"] : [])), {recursive: true});
    folder("positivafm");
    assert.equal(await findXmlMirror(root, "positivafm"), null);
    folder("positivafm991");
    folder("positivafmx");
    folder("interativa991");
    assert.equal(await findXmlMirror(root, "positivafm"), "positivafm991");
    // Only fm/am slugs have a numeric mirror, as in the renderer.
    assert.equal(await findXmlMirror(root, "interativa"), null);
    // The Interativa keeps writing its old folder too, so a vMix reading it never freezes.
    folder("interativafm");
    assert.equal(await findXmlMirror(root, "interativafm"), null);
    folder("interativafm949");
    assert.equal(await findXmlMirror(root, "interativafm"), "interativafm949");
    // Two candidates are ambiguous, so nothing is mirrored.
    folder("positivafm99");
    assert.equal(await findXmlMirror(root, "positivafm"), null);
    assert.equal(await findXmlMirror(path.join(root, "absent"), "positivafm"), null);
    assert.equal(await findXmlMirror(root, "../positivafm"), null);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test("a folder without xmls is not a mirror", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hmd-mirror-"));
  try {
    fs.mkdirSync(path.join(root, "culturafm973", "imagens"), {recursive: true});
    assert.equal(await findXmlMirror(root, "culturafm"), null);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});
