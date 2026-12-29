// The separate vMix Control and Player installers, from the same commit as the House Mix Desktop (run after build-hmd-official.mjs).
//   node scripts/package-module.mjs --module vmix --out D:/NexoBuild/vmix
// No local database, API or Node: only the screen and the link with the station. Nothing is published.
import { build, Platform, Arch } from "electron-builder";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const option = name => { const at = process.argv.indexOf("--" + name); return at > 0 ? process.argv[at + 1] : undefined; };
const MODULES = {
  vmix: { product: "House Mix - vMix Control", file: "House-Mix-vMix-Control", id: "vmixcontrol", icon: "vmix-control.ico" },
  player: { product: "House Mix - Player", file: "House-Mix-Player", id: "player", icon: "player.ico" },
};
const which = option("module"), about = MODULES[which];
assert(about, "--module vmix|player");
const version = option("version") ?? JSON.parse(readFileSync("desktop/module-version.json", "utf8"))[which], out = resolve(option("out") ?? ""), dirOnly = process.argv.includes("--dir");
assert(/^\d+\.\d+\.\d+$/.test(version ?? "") && option("out"), "--version X.Y.Z --out DIR");
assert(!existsSync(out), "--out must not exist: " + out);
execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--config", "vite.modulo.config.ts"], { stdio: "inherit" });
assert(existsSync("dist-modulo/modulo.html"), "screen missing");
const pkg = JSON.parse(readFileSync("package.json", "utf8")), icon = "desktop/assets/" + about.icon;
const files = ["module-main", "module-preload", "module-station", "locutor-updates", "ndi-bridge", "close-now", "runtime", "workstation-pairing", "team-link", "station-connection", "station-remote", "local-program-api", "local-program-tls", "local-journal-replica", "lan-discovery"].map(name => `desktop/${name}.cjs`);
// Only what the main process loads: the screen already carries its own libraries.
const modules = new Set(), queue = ["electron-updater", "ws"];
while (queue.length) { const name = queue.shift(); if (modules.has(name) || !existsSync(join("node_modules", name, "package.json"))) continue; modules.add(name); queue.push(...Object.keys(JSON.parse(readFileSync(join("node_modules", name, "package.json"), "utf8")).dependencies ?? {})); }
// The picture of the studio (NDI): the same files of the House Mix Desktop, wherever they are in this computer, checked one by one.
const pins = readFileSync("scripts/hmd-third-party.sha256", "utf8").split("\n").map(line => /^([0-9a-f]{64})  ndi-bridge\/(.+)$/.exec(line.trim())).filter(Boolean);
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex"), complete = dir => pins.length > 0 && pins.every(([, sha, name]) => existsSync(join(dir, name)) && hash(join(dir, name)) === sha);
function findNdi(dir, depth) { try { for (const item of readdirSync(dir, { withFileTypes: true })) if (item.isDirectory() && item.name !== "node_modules" && item.name !== ".git") { const next = join(dir, item.name); if (item.name === "ndi-bridge" && complete(next)) return next; const inside = depth > 0 ? findNdi(next, depth - 1) : null; if (inside) return inside; } } catch { /* folder without permission */ } return null; }
const ndi = which !== "vmix" ? null : ["desktop/runtime/ndi-bridge", option("ndi"), process.env.ProgramFiles && join(process.env.ProgramFiles, "House Mix Desktop/resources/runtime/ndi-bridge")].filter(Boolean).find(complete) ?? findNdi("C:/NexoBuild", 5);
if (which === "vmix") console.log(ndi ? "NDI preview: included" : "AVISO: vMix Control sem a previa do estudio (NDI nao encontrado neste computador)");
const config = { ...pkg.build, extends: null, appId: "br.com.nexobrasil.housemix." + about.id, productName: about.product, directories: { output: out }, npmRebuild: false,
  extraMetadata: { version, name: "housemix-" + which, main: "desktop/module-main.cjs", housemixModule: which },
  extraResources: ndi ? [{ from: ndi, to: "runtime/ndi-bridge", filter: pins.map(([, , name]) => name) }] : [],
  files: [{ from: "dist-modulo", to: "dist", filter: ["**/*", "!{xml,storage,functions,avatars,locutores,logos,programas,promocoes,selos}/**/*", "!*.xml", "!*.txt", "!.htaccess"] }, ...files, icon, "package.json", "!node_modules/**/*", ...[...modules].map(name => `node_modules/${name}/**/*`)],
  win: { ...pkg.build.win, icon, artifactName: about.file + "-${version}-Setup.${ext}", ...(process.platform === "win32" ? {} : { signAndEditExecutable: false }) },
  nsis: { ...pkg.build.nsis, installerIcon: icon, uninstallerIcon: icon, installerHeaderIcon: icon, shortcutName: about.product, include: "desktop/locutor-installer.nsh" },
  publish: { ...pkg.build.publish, channel: which } };
mkdirSync(out, { recursive: true });
// As a file with "extends: null": an object would be merged with the House Mix Desktop settings of package.json.
const configFile = out + ".json";
writeFileSync(configFile, JSON.stringify(config));
await build({ targets: Platform.WINDOWS.createTarget(dirOnly ? "dir" : "nsis", Arch.x64), config: configFile, publish: "never" });
rmSync(configFile);
const asar = join(out, "win-unpacked", "resources", "app.asar");
const { extractAll, extractFile, listPackage } = await import("@electron/asar");
assert.equal(JSON.parse(extractFile(asar, "package.json").toString()).housemixModule, which);
for (const file of files) assert(readFileSync(file).equals(extractFile(asar, file)), file);
const packed = new Set(listPackage(asar).map(name => name.replaceAll("\\", "/")));
for (const name of modules) assert(packed.has(`/node_modules/${name}/package.json`), name);
// Same rule as the House Mix Desktop: no client list inside the installer.
const catalogue = readFileSync("src/lib/clientAuthAccounts.ts", "utf8").toLowerCase();
const secret = [...new Set([...catalogue.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [], ...catalogue.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []])];
const check = out + "-check";
extractAll(asar, check);
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(join(dir, item.name)) : [join(dir, item.name)]);
for (const file of walk(join(check, "dist"))) { const text = readFileSync(file, "latin1").toLowerCase(); for (const value of secret) assert(!text.includes(value), "client data in " + file); }
rmSync(check, { recursive: true, force: true });
if (!dirOnly) {
  const setup = join(out, `${about.file}-${version}-Setup.exe`), body = readFileSync(setup);
  assert(statSync(setup).size > 30_000_000, "installer too small");
  writeFileSync(join(out, "SHA256.txt"), createHash("sha256").update(body).digest("hex") + "\n");
  console.log(about.product + " ready:", setup, Math.round(body.length / 1048576) + " MB");
}
