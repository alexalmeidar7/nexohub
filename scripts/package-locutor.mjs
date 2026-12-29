// House Mix Locutor installer from the same commit as the House Mix Desktop (run after build-hmd-official.mjs).
//   node scripts/package-locutor.mjs --out D:/NexoBuild/locutor
// It has no local database, API, Node or NDI: only the Locutor screen and the station network link. Nothing is published.
import { build, Platform, Arch } from "electron-builder";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const option = name => { const at = process.argv.indexOf("--" + name); return at > 0 ? process.argv[at + 1] : undefined; };
// Own version, changed only when something of this module changes: the House Mix can be released many times with the same Locutor.
const version = option("version") ?? JSON.parse(readFileSync("desktop/locutor-version.json", "utf8")).version, out = resolve(option("out") ?? ""), dirOnly = process.argv.includes("--dir");
assert(/^\d+\.\d+\.\d+$/.test(version ?? "") && option("out"), "--version X.Y.Z --out DIR");
assert(!existsSync(out), "--out must not exist: " + out);
execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--config", "vite.locutor.config.ts"], { stdio: "inherit" });
assert(existsSync("dist-locutor/locutor.html"), "Locutor screen missing");
const pkg = JSON.parse(readFileSync("package.json", "utf8")), icon = "desktop/assets/locutor.ico";
const files = ["locutor-main", "locutor-preload", "locutor-local-session", "locutor-updates", "close-now", "runtime", "workstation-pairing", "team-link", "station-connection", "station-remote", "local-program-api", "local-program-tls", "local-journal-replica", "lan-discovery"].map(name => `desktop/${name}.cjs`);
// Only what the main process loads: the screen already carries its own libraries.
const modules = new Set(), queue = ["electron-updater", "ws"];
while (queue.length) { const name = queue.shift(); if (modules.has(name) || !existsSync(join("node_modules", name, "package.json"))) continue; modules.add(name); queue.push(...Object.keys(JSON.parse(readFileSync(join("node_modules", name, "package.json"), "utf8")).dependencies ?? {})); }
const config = { ...pkg.build, extends: null, appId: "br.com.nexobrasil.housemix.locutor", productName: "House Mix - Locutor", directories: { output: out }, npmRebuild: false,
  extraMetadata: { version, name: "housemix-locutor", main: "desktop/locutor-main.cjs" }, extraResources: [],
  files: [{ from: "dist-locutor", to: "dist", filter: ["**/*", "!{xml,storage,functions,avatars,locutores,logos,programas,promocoes,selos}/**/*", "!*.xml", "!*.txt", "!.htaccess"] }, ...files, icon, "package.json", "!node_modules/**/*", ...[...modules].map(name => `node_modules/${name}/**/*`)],
  win: { ...pkg.build.win, icon, artifactName: "House-Mix-Locutor-Standalone-${version}-Setup.${ext}", ...(process.platform === "win32" ? {} : { signAndEditExecutable: false }) },
  nsis: { ...pkg.build.nsis, installerIcon: icon, uninstallerIcon: icon, installerHeaderIcon: icon, shortcutName: "House Mix - Locutor", include: "desktop/locutor-installer.nsh" },
  publish: { ...pkg.build.publish, channel: "locutor" } };
mkdirSync(out, { recursive: true });
// As a file with "extends: null": an object would be merged with the House Mix Desktop settings of package.json.
const configFile = out + ".json";
writeFileSync(configFile, JSON.stringify(config));
await build({ targets: Platform.WINDOWS.createTarget(dirOnly ? "dir" : "nsis", Arch.x64), config: configFile, publish: "never" });
rmSync(configFile);
const asar = join(out, "win-unpacked", "resources", "app.asar");
execFileSync(process.execPath, ["scripts/verify-locutor-package.cjs", asar], { stdio: "inherit" });
const { extractAll, extractFile, listPackage } = await import("@electron/asar");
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
  const setup = join(out, `House-Mix-Locutor-Standalone-${version}-Setup.exe`), body = readFileSync(setup);
  assert(statSync(setup).size > 30_000_000, "installer too small");
  writeFileSync(join(out, "SHA256.txt"), createHash("sha256").update(body).digest("hex") + "\n");
  console.log("Locutor ready:", setup, Math.round(body.length / 1048576) + " MB");
}
