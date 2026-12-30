const { contextBridge, ipcRenderer } = require("electron");

// Transport-level events come from the native Desktop bridge only. These are
// local filesystem operations, NOT cloud synchronization or Supabase writes.
const activitySubscribers = new Set();
let activitySeq = 0;
function dispatchLocalActivity(event) {
  for (const listener of activitySubscribers) {
    try { listener(event); } catch { /* one listener cannot break a file operation */ }
  }
}
ipcRenderer.on("housemix:local-activity", (_event, activity) => dispatchLocalActivity(activity));
async function trackedLocalInvoke(operation, channel, ...args) {
  const id = "native-" + ++activitySeq;
  dispatchLocalActivity({ id, phase: "start", operation });
  try {
    const value = await ipcRenderer.invoke(channel, ...args);
    dispatchLocalActivity({ id, phase: "end", operation, ok: true });
    return value;
  } catch (error) {
    dispatchLocalActivity({ id, phase: "end", operation, ok: false });
    throw error;
  }
}
contextBridge.exposeInMainWorld("houseMixDesktop", Object.freeze({
  videoEditor: (operation, value) => ipcRenderer.invoke("housemix:video-editor", operation, value),
  onVideoEditor: callback => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on("housemix:video-editor-news", listener);
    return () => ipcRenderer.removeListener("housemix:video-editor-news", listener);
  },
  onLocalActivity: (callback) => {
    if (typeof callback !== "function") return () => {};
    activitySubscribers.add(callback);
    return () => activitySubscribers.delete(callback);
  },
  isDesktop: true,
  // Only the hidden window that answers the scene page of the vMix uses this (desktop/scene-server.cjs).
  sceneRelay: Object.freeze({
    onRequest: callback => {
      const listener = (_event, request) => callback(request);
      ipcRenderer.on("housemix:scene-request", listener);
      ipcRenderer.send("housemix:scene-ready");
      return () => ipcRenderer.removeListener("housemix:scene-request", listener);
    },
    reply: (id, ok, value) => ipcRenderer.send("housemix:scene-reply", id, ok, value),
    push: message => ipcRenderer.send("housemix:scene-push", message),
  }),
  canProvisionLocalServer: () => ipcRenderer.invoke("housemix:can-provision-server"),
  provisionLocalServer: station => ipcRenderer.invoke("housemix:provision-server", station),
  canPairWorkstation: recovery => ipcRenderer.invoke("housemix:can-pair-workstation", recovery === true),
  pairWorkstation: code => ipcRenderer.invoke("housemix:pair-workstation", code),
  stationLink: operation => ipcRenderer.invoke("housemix:station-link", operation),
  teamAccess: value => ipcRenderer.invoke("housemix:team-access", value),
  firstAccess: (op, value) => ipcRenderer.invoke("housemix:first-access", op, value),
  getLocalServerStatus: () => ipcRenderer.invoke("housemix:local-server-status"),
  onLocalServerStatus: callback => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("housemix:local-server-status", listener);
    return () => ipcRenderer.removeListener("housemix:local-server-status", listener);
  },
  getLocalServerDetail: () => ipcRenderer.invoke("housemix:local-server-detail"),
  onLocalServerDetail: callback => {
    const listener = (_event, detail) => callback(detail);
    ipcRenderer.on("housemix:local-server-detail", listener);
    return () => ipcRenderer.removeListener("housemix:local-server-detail", listener);
  },
  repairLocalServer: () => ipcRenderer.invoke("housemix:local-server-repair"),
  saveLocalServerDiagnostic: () => ipcRenderer.invoke("housemix:local-server-diagnostic"),
  restartDesktop: () => ipcRenderer.invoke("housemix:restart-desktop"),
  onPlanADue: callback => {
    const listener = () => callback();
    ipcRenderer.on("housemix:plan-a-due", listener);
    return () => ipcRenderer.removeListener("housemix:plan-a-due", listener);
  },
  getLocalServerProblem: () => ipcRenderer.invoke("housemix:local-server-problem"),
  onLocalServerProblem: callback => {
    const listener = (_event, problem) => callback(problem);
    ipcRenderer.on("housemix:local-server-problem", listener);
    return () => ipcRenderer.removeListener("housemix:local-server-problem", listener);
  },
  localMusic: (operation, value) => ipcRenderer.invoke("housemix:local-music", operation, value),
  onLocalMusic: callback => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on("housemix:local-music-update", listener);
    return () => ipcRenderer.removeListener("housemix:local-music-update", listener);
  },
  onLocalMusicXmlStatus: callback => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("housemix:local-music-xml-status", listener);
    return () => ipcRenderer.removeListener("housemix:local-music-xml-status", listener);
  },
  onLocalMusicStatus: callback => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("housemix:local-music-status", listener);
    return () => ipcRenderer.removeListener("housemix:local-music-status", listener);
  },
  localPrograms: (operation, value) => ipcRenderer.invoke("housemix:local-programs", operation, value),
  onLocalPrograms: (callback) => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on("housemix:local-programs-update", listener);
    return () => ipcRenderer.removeListener("housemix:local-programs-update", listener);
  },
  onLocalScripts: callback => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on("housemix:local-scripts-update", listener);
    return () => ipcRenderer.removeListener("housemix:local-scripts-update", listener);
  },
  onLocalCommercial: callback => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on("housemix:local-commercial-update", listener);
    return () => ipcRenderer.removeListener("housemix:local-commercial-update", listener);
  },
  rememberLogin: (operation, credentials) => ipcRenderer.invoke("housemix:remember-login", operation, credentials),
  generateLocalText: (system, prompt) => ipcRenderer.invoke("housemix:local-ai", { system, prompt }),
  transcribeLocalAudio: (streamUrl) => ipcRenderer.invoke("housemix:local-transcribe", streamUrl),
  listLocalTranscriptions: (stationId) => ipcRenderer.invoke("housemix:local-transcripts-read", stationId),
  appendLocalTranscription: (stationId, text, start, end) =>
    ipcRenderer.invoke("housemix:local-transcripts-append", stationId, text, start, end),
  fetchVmixApi: (base, apiPath, username, password) => ipcRenderer.invoke("housemix:vmix-api", base, apiPath, username, password),
  runVmixBatch: (base, paths, username, password) => ipcRenderer.invoke("housemix:vmix-batch", base, paths, username, password),
  sitePublish: value => ipcRenderer.invoke("housemix:site-publish", value),
  tickerFeed: (kind, value) => ipcRenderer.invoke("housemix:ticker-feed", kind, value),
  serverSchedulesVmix: process.env.HOUSEMIX_VMIX_SCHEDULER === "true",
  platform: process.platform,
  version: process.env.npm_package_version || "0.0.0",
  openExternal: (url) => ipcRenderer.invoke("housemix:open-external", url),
  onPlayerOAuthCallback: (callback) => {
    const listener = (_event, url) => callback(url);
    ipcRenderer.on("housemix:player-oauth-callback", listener);
    return () => ipcRenderer.removeListener("housemix:player-oauth-callback", listener);
  },
  getAppVersion: () => ipcRenderer.invoke("housemix:app-version"),
  getDeviceIdentity: () => ipcRenderer.invoke("housemix:device-identity"),
  stationActivation: (action,args) => ipcRenderer.invoke("housemix:station-activation",action,args),
  localAccount: (operation,args) => ipcRenderer.invoke("housemix:local-account",operation,args),
  // Local mode: one vMix Control window, outside the House Mix, and one vMix executor at a time.
  openLocalVmixControl: () => ipcRenderer.invoke("housemix:open-vmix-control"),
  vmixClaim: (key, release) => ipcRenderer.invoke("housemix:vmix-claim", key, release === true),
  vmixExecutorReady: (ready) => ipcRenderer.invoke("housemix:vmix-executor", ready === true),
  onLocalAccountChanged: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("housemix:local-account-changed", listener);
    return () => ipcRenderer.removeListener("housemix:local-account-changed", listener);
  },
  getLanRole: (stationId) => ipcRenderer.invoke("housemix:lan-role-get", stationId),
  setLanRole: (stationId, role) => ipcRenderer.invoke("housemix:lan-role-set", stationId, role),
  onLanRoleChanged: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("housemix:lan-role-changed", listener);
    return () => ipcRenderer.removeListener("housemix:lan-role-changed", listener);
  },
  getStartWithWindows: () => ipcRenderer.invoke("housemix:get-start-with-windows"),
  setStartWithWindows: (enabled) => ipcRenderer.invoke("housemix:set-start-with-windows", enabled),
  getUpdateStatus: () => ipcRenderer.invoke("housemix:update-status"),
  downloadUpdate: () => ipcRenderer.invoke("housemix:download-update"),
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("housemix:update-status", listener);
    return () => ipcRenderer.removeListener("housemix:update-status", listener);
  },
  installUpdate: () => ipcRenderer.invoke("housemix:install-update"),
  versions: value => ipcRenderer.invoke("housemix:versions", value),
  getLocalRoteiroSource: (id) => ipcRenderer.invoke("housemix:roteiro-source", id),
  pickLocalRoteiroSource: (id) => ipcRenderer.invoke("housemix:roteiro-pick", id),
  readLocalRoteiroSource: (id) => trackedLocalInvoke("read", "housemix:roteiro-read", id),
  getLocalMusicSource: (stationId) => ipcRenderer.invoke("housemix:music-source", stationId),
  pickLocalMusicSource: (stationId) => ipcRenderer.invoke("housemix:music-pick", stationId),
  readLocalMusicSource: (stationId) => trackedLocalInvoke("read", "housemix:music-read", stationId),
  onLocalMusicChanged: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, stationId) => callback(stationId);
    ipcRenderer.on("housemix:music-changed", listener);
    return () => ipcRenderer.removeListener("housemix:music-changed", listener);
  },
  initializeLocalAssets: (slug) => ipcRenderer.invoke("housemix:assets-init", slug),
  readSharedWeather: (stationId, slug) => ipcRenderer.invoke("housemix:weather-replica", "read", stationId, slug),
  publishSharedWeather: (stationId, slug, xml) => ipcRenderer.invoke("housemix:weather-replica", "publish", stationId, slug, xml),
  readSharedXml: (stationId, slug, filename) => ipcRenderer.invoke("housemix:weather-replica", "read", stationId, slug, null, filename),
  publishSharedXml: (stationId, slug, filename, xml) => ipcRenderer.invoke("housemix:weather-replica", "publish", stationId, slug, xml, filename),
  getNativeConsumption: () => ipcRenderer.invoke("housemix:native-consumption"),
  getXmlPath: (slug, filename) => ipcRenderer.invoke("housemix:xml-path", slug, filename),
  saveXml: (slug, filename, content) => ipcRenderer.invoke("housemix:xml-save", slug, filename, content),
  readXml: (slug, filename) => trackedLocalInvoke("read", "housemix:xml-read", slug, filename),
  cacheImage: (url, hint, slug, refresh = false) => ipcRenderer.invoke("housemix:image-cache", url, hint, slug, refresh),
  cacheImageFileUrl: (url, hint, slug) => ipcRenderer.invoke("housemix:image-cache-file-url", url, hint, slug),
  getCachedImageFileUrl: (url, hint, slug) => trackedLocalInvoke("read", "housemix:image-cached-file-url", url, hint, slug),
  saveLocalImage: (slug, bytes, contentType, hint) => trackedLocalInvoke("write", "housemix:image-save-local", slug, bytes, contentType, hint),
  getWindowState: () => ipcRenderer.invoke("housemix:window-state"),
  toggleFullscreen: () => ipcRenderer.invoke("housemix:window-fullscreen")
}));
