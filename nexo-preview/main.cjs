const { app, BrowserWindow, shell, ipcMain } = require("electron");
const path = require("node:path");

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: "#080d18",
    title: "Nexo Studio",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.maximize();
  win.loadFile(path.join(__dirname, "studio.html"));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

ipcMain.on("preview:key", (event, key) => {
  const allowed = { ArrowUp: "UP", ArrowDown: "DOWN", ArrowLeft: "LEFT", ArrowRight: "RIGHT", Enter: "ENTER", Escape: "ESC", Backspace: "BACK" };
  const keyCode = allowed[key];
  if (!keyCode) return;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  win.webContents.sendInputEvent({ type: "keyDown", keyCode });
  win.webContents.sendInputEvent({ type: "keyUp", keyCode });
});

// The optional APK lab was not included in earlier distributions.
const fs = require("node:fs");
const labEntry = path.join(__dirname, "lab", "main.cjs");
if (fs.existsSync(labEntry)) {
  require(labEntry).register();
} else {
  const unavailable = () => ({ ok: false, error: "Laboratório APK não instalado nesta versão." });
  ipcMain.handle("lab:open", unavailable);
  ipcMain.handle("lab:action", unavailable);
}

require("./studio.cjs").register({ app, ipcMain });
app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
