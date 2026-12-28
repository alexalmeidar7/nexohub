// "Atualizar agora": closing the question focuses the window, which searches again. The answer must still count.
const assert = require("node:assert/strict"), test = require("node:test"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8");
const cut = (from, to) => { const a = source.indexOf(from), b = source.indexOf(to, a); assert.ok(a > 0 && b > a, from); return source.slice(a, b); };
async function run(answer) {
  const calls = [], on = {}, box = { console, setTimeout, clearTimeout, setInterval, Promise, String, Math, process: { platform: "win32" }, app: { isPackaged: true, getPath: () => "/x" }, isLocutor: false,
    latestUpdateStatus: { status: "idle" }, updateDownloaded: false, updateScreen: null, installingDownloadedUpdate: false, updateCheckInFlight: false, askingUpdate: false, updateNotes: "", desktopAutoUpdater: null, isTrustedDesktopRenderer: () => true, writeLocalServerLog() {} };
  const frame = {}; box.mainWindow = { isDestroyed: () => false, webContents: { send() {}, mainFrame: frame } };
  const updater = { on: (n, f) => { on[n] = f; }, async checkForUpdates() { calls.push("search"); on["checking-for-update"](); await null; on["update-available"]({ version: "1.0.136" }); } };
  box.require = name => name === "electron-updater" ? { autoUpdater: updater } : { paused: () => false };
  box.updateWithScreen = async () => { calls.push("update " + box.latestUpdateStatus.version); return true; };
  box.dialog = { showMessageBox: () => new Promise(done => setImmediate(() => { void box.checkForDesktopUpdate(); done({ response: answer }); })) }; box.handlers = {}; box.ipcMain = { handle: (n, f) => { box.handlers[n] = f; } };
  vm.createContext(box); vm.runInContext(cut("function configureAutoUpdater()", "function scheduleDesktopUpdates()") + cut('ipcMain.handle("housemix:install-update"', 'ipcMain.handle("housemix:assets-init"'), box);
  box.configureAutoUpdater(); await box.checkForDesktopUpdate(); assert.equal(box.latestUpdateStatus.status, "available");
  const result = await box.handlers["housemix:install-update"]({ sender: box.mainWindow.webContents, senderFrame: frame }); return { calls, result, status: box.latestUpdateStatus.status };
}
test("the answer to the update question is never lost", async () => { assert.deepEqual(await run(1), { calls: ["search", "update 1.0.136"], result: true, status: "available" }); });
test("'Agora não' keeps the offer", async () => { assert.deepEqual(await run(0), { calls: ["search"], result: false, status: "available" }); });
