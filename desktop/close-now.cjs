"use strict";
// The X always closes. A busy or frozen page used to hold the window open: it leaves the screen at once and,
// if the page does not finish in a moment, it is ended.
function closeAtOnce(win, log = () => {}, limit = 1500) {
  if (win.houseMixClosing || win.isDestroyed()) return;
  win.houseMixClosing = true;
  const started = Date.now();
  win.hide();
  const late = setTimeout(() => { if (!win.isDestroyed()) { log("window did not answer the close, ended"); win.destroy(); } }, limit);
  win.once("closed", () => { clearTimeout(late); if (Date.now() - started > 1000) log(`window closed after ${Date.now() - started} ms`); });
}
module.exports = { closeAtOnce };
