"use strict";
// House Mix vMix Control and House Mix Player as separate programs. No database, API or server of their own: each one is
// a screen of the station, inside its network or outside it (station-connection.cjs).
const { app, BrowserWindow, protocol, net, shell, ipcMain, dialog, safeStorage } = require("electron");
const path = require("node:path"), fs = require("node:fs"), os = require("node:os"), { pathToFileURL } = require("node:url");
const { resolveRendererRequestPath, isAllowedExternalUrl } = require("./runtime.cjs");
const { createStationConnection } = require("./station-connection.cjs");
const { createModuleStation } = require("./module-station.cjs");
const { createLocutorUpdates } = require("./locutor-updates.cjs");
const { closeAtOnce } = require("./close-now.cjs");
const { startNdiBridge } = require("./ndi-bridge.cjs");
const which = process.env.HOUSEMIX_MODULE && !app.isPackaged ? process.env.HOUSEMIX_MODULE : require("../package.json").housemixModule;
const MODULES = {
  vmix: { product: "House Mix - vMix Control", short: "vMix Control", icon: "vmix-control.ico", profiles: ["vmix"], channel: "vmix" },
  player: { product: "House Mix - Player", short: "Player", icon: "player.ico", profiles: ["player"], channel: "player" },
};
const about = MODULES[which];
if (!about) throw new Error("unknown_module");
if (app.isPackaged) process.env.HOUSEMIX_PACKAGED = "true";
app.setName(about.product);
app.setPath("userData", path.join(app.getPath("appData"), about.product));
protocol.registerSchemesAsPrivileged([{ scheme: "housemix", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
// The preview of another vMix Control comes straight by the station's network: the addresses cannot be hidden from it.
app.commandLine.appendSwitch("disable-features", "WebRtcHideLocalIpsWithMdns");
let win = null;
const page = which === "vmix" ? "/vmix-control/automation" : "/player", entry = `housemix://desktop${page}?modulo=${which}`;
const trusted = event => { if (!win || event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url.split("#")[0] !== entry) throw new Error("untrusted_renderer"); };
const send = (channel, value) => { if (win && !win.webContents.isDestroyed()) win.webContents.send(channel, value); };
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win && !win.houseMixClosing) { if (win.isMinimized()) win.restore(); win.focus(); } });
  void app.whenReady().then(start);
}
app.on("window-all-closed", () => { setTimeout(() => app.exit(0), 5000).unref?.(); app.quit(); });

function create() {
  win = new BrowserWindow({ title: about.product, width: 1440, height: 900, minWidth: 900, minHeight: 600, show: false, autoHideMenuBar: true, backgroundColor: "#0a0f1e", icon: path.join(__dirname, "assets", about.icon),
    webPreferences: { preload: path.join(__dirname, "module-preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, backgroundThrottling: false } });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(({ url }) => { if (isAllowedExternalUrl(url)) void shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (event, url) => { if (url === entry) return; event.preventDefault(); if (isAllowedExternalUrl(url)) void shell.openExternal(url); });
  win.once("ready-to-show", () => { win.maximize(); win.show(); });
  const own = win;
  own.on("close", event => { if (!event.defaultPrevented) closeAtOnce(own, message => console.warn(about.short + ":", message)); });
  own.on("closed", () => { win = null; });
  void win.loadURL(entry);
}

async function start() {
  const root = path.join(app.getAppPath(), "dist");
  const label = (os.hostname().replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 60) || "Computador") + ` (${about.short})`;
  const connection = createStationConnection({ directory: app.getPath("userData"), encryption: safeStorage, label, profiles: about.profiles, stationEmail: true, notify: value => send("modulo:access", value) });
  const station = createModuleStation({ connection, send });
  protocol.handle("housemix", async request => {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    const url = new URL(request.url), sha = /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(url.pathname)?.[1];
    if (url.hostname !== "desktop") return new Response("Not found", { status: 404 });
    if (sha) return station.mediaResponse(sha);
    if (!path.extname(url.pathname) && url.pathname !== page) return new Response("Not found", { status: 404 });
    const file = resolveRendererRequestPath(url.pathname === page ? "housemix://desktop/modulo.html" : request.url, root, item => fs.existsSync(item) && fs.statSync(item).isFile());
    return file ? net.fetch(pathToFileURL(file).href) : new Response("Not found", { status: 404 });
  });
  await connection.load();
  ipcMain.handle("modulo:station", async (event, operation, value) => {
    trusted(event);
    if (operation === "forget") {
      const { response } = await dialog.showMessageBox(win, { type: "question", title: about.product, message: "Trocar a rádio deste programa?", detail: "Será preciso entrar de novo com o e-mail e a senha. Nenhum dado da rádio é apagado.", buttons: ["Trocar de rádio", "Cancelar"], defaultId: 1, cancelId: 1 });
      if (response !== 0) return false;
      await station.logout(); await connection.remove(); return true;
    }
    return station.access(operation, value);
  });
  ipcMain.handle("modulo:programs", (event, operation, value) => { trusted(event); return station.programs(operation, value); });
  ipcMain.handle("modulo:music", (event, operation, value) => { trusted(event); return station.music(operation, value); });
  ipcMain.handle("modulo:vmix", (event, base, target, value) => { trusted(event); if (which !== "vmix") throw new Error("vmix_unavailable"); return station.vmix(base, target, value); });
  ipcMain.handle("modulo:window", (event, operation) => { trusted(event); if (operation === "fullscreen") win.setFullScreen(!win.isFullScreen()); return operation === "fullscreen" ? win.isFullScreen() : { auxiliary: false, fullscreen: win.isFullScreen() }; });
  ipcMain.handle("modulo:external", (event, url) => { trusted(event); if (!isAllowedExternalUrl(url)) return false; void shell.openExternal(url); return true; });
  ipcMain.handle("modulo:startup", (event, enabled) => {
    trusted(event);
    const supported = process.platform === "win32" && app.isPackaged, place = { path: process.execPath, args: [] };
    if (supported && typeof enabled === "boolean") app.setLoginItemSettings({ openAtLogin: enabled, ...place });
    return { supported, enabled: supported && app.getLoginItemSettings(place).openAtLogin };
  });
  // Own version and own channel, as in the Locutor: it looks for a new one and the button installs it.
  const updates = createLocutorUpdates({ version: app.getVersion(), channel: about.channel, updater: app.isPackaged ? () => require("electron-updater").autoUpdater : null,
    publish: state => send("modulo:update-state", state), log: message => console.warn(about.short + " update:", message) });
  ipcMain.handle("modulo:update", (event, operation) => { trusted(event); return updates.run(operation); });
  // The picture of the studio (NDI) only exists in the station's network.
  const ndi = which === "vmix" && process.platform === "win32" ? startNdiBridge({ executablePath: path.join(process.resourcesPath, "runtime", "ndi-bridge", "NexoHubBridge.exe") }) : null;
  app.on("before-quit", () => { ndi?.stop(); void station.logout(true); });
  create(); updates.start();
}
