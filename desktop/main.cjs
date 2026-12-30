const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { pathToFileURL, fileURLToPath } = require("node:url");
const { app, BrowserWindow, dialog, shell, protocol, net, Notification, ipcMain, safeStorage, nativeImage, session } = require("electron");
const { spawn, execFile } = require("node:child_process");
const { createWindowOptions, isAllowedExternalUrl, resolveRendererRequestPath } = require("./runtime.cjs");
const { startLocalApiHost, hasProvisionedDatabase, failureMessage } = require("./local-api-host.cjs");
const { createLocalServerLog } = require("./local-server-log.cjs");
const { createLocalRuntimeSupervisor } = require("./local-runtime-supervisor.cjs");
const { createRuntimeRepair } = require("./local-runtime-repair.cjs");
const stationLink = require("./station-link.cjs");
const { createFirstAccess, createNexoAccess } = require("./first-access.cjs");
const { createStationMediaCache } = require("./station-media-cache.cjs");
const { createWorkstationPairing, workstationEnvironment } = require("./workstation-pairing.cjs");
const { joinTeam } = require("./team-link.cjs");
const { createLocalProgramApi } = require("./local-program-api.cjs");
const { createLocalMusicApi } = require("./local-music-api.cjs");
const { createLocalMusicRuntime } = require("./local-music-runtime.cjs");
const { createLocalMusicXmlSink } = require("./local-music-xml.cjs");
const { openLocalJournalReplica } = require("./local-journal-replica.cjs");
const { createWeatherReplica, weatherReplicaConfig } = require("./weather-replica.cjs");
const { createTickerFeed } = require("./ticker-feed.cjs");
const { createArticleReader } = require("./article-reader.cjs");
const webImages = createTickerFeed(), webPhotos = new Map();
const { startWeatherFile, localizeWeatherIcons } = require("./weather-file.cjs");
const { createImageDownloadCoordinator } = require("./image-download-coordinator.cjs");
const { startNdiBridge } = require("./ndi-bridge.cjs");
const { localModeRequestAllowed, localMediaHash, createLocalMediaReader, createTrackArtwork } = require("./local-mode-media.cjs");
const { fetchVmixApi, createVmixRunner } = require("./vmix-api.cjs");
const { closeAtOnce } = require("./close-now.cjs");
const vmixRunner = createVmixRunner();
let drainingVmix = false, vmixGone = false, openAgain = false;
// The station's local session (remembered token only, never the password), kept encrypted by Windows (DPAPI).
let localSession = null, localSessionRemember = true;
const localSessionFile = () => path.join(app.getPath("userData"), "local-session.bin");
function writeLocalSession(session, once, remove) {
  try {
    if (remove || !session || (!localSessionRemember && !once)) { fs.rmSync(localSessionFile(), { force: true }); return; }
    fs.writeFileSync(localSessionFile(), safeStorage.encryptString(JSON.stringify({ resume: session.resume, email: session.email, ...(once ? { once: true } : {}) })));
  } catch {}
}
function readLocalSession() {
  try {
    const value = JSON.parse(safeStorage.decryptString(fs.readFileSync(localSessionFile())));
    return typeof value?.resume === "string" ? value : null;
  } catch { return null; }
}
function clearLocalSession() {
  localSession = null;
  try { fs.rmSync(localSessionFile(), { force: true }); } catch {}
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("housemix:local-account-changed", { signedIn: false });
}
function ensureLocalSession() { if (!localSession?.resume) throw new Error("local_sign_in_required"); }
async function stationModuleSession(api) {
  ensureLocalSession();
  try { return await api.session({ resume: localSession.resume }); }
  catch (error) { logStationModule("programs", error); if (error.message === "invalid_local_session") clearLocalSession(); throw error; }
}
// The real reason a module could not open with the station session (never a token or a password).
function logStationModule(module, error) {
  try { writeLocalServerLog(`station session ${module} failed reason=${String(error?.code ?? error?.message ?? "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60)}`); } catch {}
}
const { generateLocalText } = require("./local-free-ai.cjs");
const { transcribeLocalAudio } = require("./local-whisper.cjs");
const { appendTranscription, listTranscriptions } = require("./local-transcription-store.cjs");
const { writeXmlIfChanged } = require("./local-xml-write.cjs");
const {startStudioFeeds}=require("./studio-feed-publisher.cjs");
const {acceptXmlTargets}=require("./local-xml-targets.cjs");
const {createVmixExecutor}=require("./vmix-executor.cjs");
const TRANSPARENT_PNG="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==";
const { readStationRole, writeStationRole } = require("./lan-role-preference.cjs");
const { getDesktopDeviceIdentity } = require("./device-identity.cjs");
const { createActivation, sessionEnv } = require("./station-activation.cjs");
const { assertStationActivationRequest, finalSwitchReleased } = require("./plan-a-activation-lock.cjs");
let activation, primarySession;
const { createLocalMusicSourceManager } = require("./local-music-source.cjs");
const { saveVmixUpdateRestore, takeVmixUpdateRestore } = require("./auto-update-schedule.cjs");

const isLocutor = app.getName() === "House Mix - Locutor";
const isProgramsHomologation = app.getName() === "House Mix Desktop Homologacao";
let localWorkspace = !isLocutor && (process.env.HOUSEMIX_LOCAL_WORKSPACE_APPROVED === "true" ||
  (isProgramsHomologation && require("../package.json").offlinePilot === true));
let pairedWorkstation;
let workstationPairing;
if (isProgramsHomologation) {
  const profile = path.join(app.getPath("appData"), "House Mix Desktop Homologacao");
  fs.mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
}
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();

// A standard custom scheme gives BrowserRouter a real "/" origin in Electron.
// Register privileges before app readiness, as required by Electron.
protocol.registerSchemesAsPrivileged([{
  scheme: "housemix",
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
}, {
  scheme: "housemix-local",
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
}]);

let mainWindow;
// Why the last start failed (plain words for the screen); the exact reason is in the log file.
let localServerProblem = null;
let localServerLog = null;
const writeLocalServerLog = line => {
  try {
    localServerLog ??= createLocalServerLog(path.join(localRuntimeRoot(), "logs"));
    localServerLog.write(line);
  } catch {}
};
let weatherReplica;
const nativeDownloads = { requests: 0, bytes: 0, cacheHits: 0, joinedRequests: 0, errors: 0 };
const nativeSupabaseImages = { supabaseImageRequests: 0, supabaseImageBytes: 0 };
const nativeVmixImages = { vmixImageRequests: 0, vmixImageBytes: 0 };
const weatherConsumption = { weatherReads: 0, weatherHits: 0, weatherEnqueued: 0 };
let ndiBridge;
// Local mode: reads one image of the station from its own database (photos, logos), for the renderer protocol.
let localMediaReader = null;
let videoStudio = null;
let isQuitting = false;
let desktopAutoUpdater = null;
let updateCheckInFlight = false;
let askingUpdate = false;
let updateDownloaded = false;
let updateCheckTimer = null;
let latestUpdateStatus = { status: "idle" };
// The opening and updating screens. They only tell what is happening: any problem with them shows the House Mix as before.
let openingScreen = null, opening = null, openingShow = null, updateScreen = null, updateNotes = "";
function startOpening() {
  if (isLocutor || isProgramsHomologation || (!app.isPackaged && process.env.HOUSEMIX_SPLASH !== "true")) return;
  try {
    const { createSplash, createOpening } = require("./splash.cjs");
    const end = () => { const screen = openingScreen; openingScreen = null; try { openingShow?.(); } catch {} setTimeout(() => screen?.close(), 150); };
    let latest = null;
    openingScreen = createSplash({ BrowserWindow, kind: "opening", icon: path.join(__dirname, "assets", "house-mix.ico"),
      onRetry: () => { opening?.retrying(); if (latest === "TL-01") mainWindow?.webContents.reload(); else if (pairedWorkstation) void findPrincipal(); else void localRuntime.repairNow().catch(() => {}); },
      onClose: () => app.quit(), onGone: () => { openingScreen = null; opening?.finish(); } });
    const show = next => { latest = next.erro ? /Código (\S+)$/.exec(next.t)?.[1] ?? null : null; openingScreen?.set(next); };
    // What this computer has to wait for is known a moment later (which kind of computer it is).
    show({ v: "v. " + app.getVersion(), k: "agora:", t: "iniciando o House Mix...", erro: false });
    openingWaits = options => { opening = createOpening({ version: app.getVersion(), show, done: end, ...options }); opening.server(localRuntime.detail()); opening.refresh(); };
  } catch (error) { openingScreen?.close(); openingScreen = null; opening = null; writeLocalServerLog("opening screen unavailable reason=" + String(error?.message ?? "").replace(/[^A-Za-z0-9_ .-]/g, "").slice(0, 80)); }
}
let openingWaits = null;
/** The secondary asks for the principal until it answers; the screen shows it after 25 s. */
async function findPrincipal() {
  for (let n = 0; n < 400 && opening && !opening.finished(); n++) {
    try { await createLocalProgramApi(workstationEnvironment(pairedWorkstation, process.env)).ping(); opening?.principal(); return; } catch { await new Promise(done => setTimeout(done, 3000)); }
  }
}
let updateInstallTimer = null;
let installingDownloadedUpdate = false;
let localMusicSources = null;
let localRoteiroSources = null;
function getLocalRoteiroSources() {
  if (!localRoteiroSources) localRoteiroSources = createLocalMusicSourceManager(path.join(app.getPath("userData"), "roteiro-sources"));
  return localRoteiroSources;
}
let pendingPlayerOAuthCallback = null;
const auxiliaryWindows = new WeakSet();

function forwardPlayerOAuthCallback(rawUrl) {
  try {
    const callbackUrl = new URL(rawUrl);
    if (callbackUrl.protocol !== "housemix:" || callbackUrl.hostname !== "desktop" || callbackUrl.pathname !== "/oauth-callback" || !callbackUrl.searchParams.has("code")) return;
    pendingPlayerOAuthCallback = callbackUrl.toString();
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.isLoading() === false) {
      mainWindow.webContents.send("housemix:player-oauth-callback", pendingPlayerOAuthCallback);
      pendingPlayerOAuthCallback = null;
    }
  } catch { /* Ignore malformed external protocol URLs. */ }
}

if (hasSingleInstanceLock) {
  app.on("second-instance", (_event, commandLine) => {
    const callbackUrl = commandLine.find((arg) => arg.startsWith("housemix://desktop/oauth-callback"));
    if (callbackUrl) forwardPlayerOAuthCallback(callbackUrl);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.houseMixClosing) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (isQuitting || drainingVmix) {
      // Opened again while the previous one still closes the database: it opens by itself as soon as that ends.
      openAgain = true;
    } else if (app.isReady() && (!opening || opening.finished())) createMainWindow();
  });
  app.on("open-url", (event, callbackUrl) => {
    event.preventDefault();
    forwardPlayerOAuthCallback(callbackUrl);
  });
}

function getLocalAssetsRoot() {
  if(isProgramsHomologation||!app.isPackaged&&process.env.HOUSEMIX_DEV_ASSETS_IN_PROFILE==="true")
    return path.join(app.getPath("userData"),"arquivos_locais");
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  return isLocutor ? path.join(app.getPath("userData"), "arquivos_locais") : path.join(programFiles, "House Mix Desktop", "arquivos_locais");
}

function safeAccountSlug(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(value) ? value.toLowerCase() : null;
}

function accountAssetsRoot(accountSlug) {
  const slug = safeAccountSlug(accountSlug);
  if (!slug) throw new Error("Invalid account slug");
  return path.join(getLocalAssetsRoot(), slug);
}

function safeXmlName(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,79}\.xml$/i.test(value);
}

function xmlFilePath(accountSlug, filename) {
  if (!safeXmlName(filename)) throw new Error("Invalid XML filename");
  return path.join(accountAssetsRoot(accountSlug), "xmls", filename);
}

function imageCategory(sourceUrl, hint = "") {
  const value = `${sourceUrl} ${hint}`.toLowerCase();
  const pathname = (() => { try { return new URL(sourceUrl).pathname.toLowerCase(); } catch { return ""; } })();
  if (/video[-_ ]cover|capa[-_ ]video/.test(value)) return "player/capas-videos";
  if (/video[-_ ]thumb|thumb[-_ ]video/.test(value)) return "player/thumb-videos";
  if (/player.{0,30}(logo[-_ ]canal|canal.{0,12}logo)|(logo[-_ ]canal|canal.{0,12}logo).{0,30}player/.test(value)) return "player/logo-canal";
  if (/player.{0,30}(capa[-_ ]canal|canal.{0,12}capa)|(capa[-_ ]canal|canal.{0,12}capa).{0,30}player/.test(value)) return "player/capa-canal";
  if (/player.{0,30}(thumb[-_ ]canal|canal.{0,12}thumb)|(thumb[-_ ]canal|canal.{0,12}thumb).{0,30}player/.test(value)) return "player/thumb-canal";
  if (/apresentador|locutor|speaker|host/.test(value)) return "apresentadores";
  if (/banner/.test(value)) return "banners";
  if (/fundo|background|wallpaper/.test(value)) return "fundos";
  if (/selo/.test(value)) return "selos";
  if (/thumb|thumbnail/.test(value) && /player|canal/.test(value)) return "player/thumb-canal";
  if (/capa|album|cover|artwork/.test(value) || /\/images\/cover\//.test(pathname)) return "capas";
  if (/\/images\/artist\//.test(pathname) || /deezer.{0,20}(artista|artist)|(artista|artist).{0,20}deezer/.test(value)) return "deezer";
  if (/logo|patrocin|sponsor|anunciante/.test(value)) return "logos";
  return "diversas";
}

function cachedImagePath(accountSlug, relativePath) {
  if (typeof relativePath !== "string" || !/^imagens\/(apresentadores|banners|fundos|capas|selos|deezer|logos|diversas|geral|player\/(?:logo-canal|capa-canal|thumb-canal|capas-videos|thumb-videos))\/[a-f0-9]{64}\.(?:png|jpe?g|webp|gif|avif|svg|bmp|tiff?)$/i.test(relativePath)) {
    throw new Error("Invalid local image path");
  }
  const root = path.resolve(accountAssetsRoot(accountSlug), "imagens");
  const target = path.resolve(accountAssetsRoot(accountSlug), relativePath);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid local image path");
  return target;
}

function legacyCachedImagePath(relativePath) {
  if (typeof relativePath !== "string" || !/^imagens\/(apresentadores|banners|fundos|programas|logos|geral)\/[a-f0-9]{64}\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(relativePath)) return null;
  const root = path.resolve(getLocalAssetsRoot(), "imagens");
  const target = path.resolve(getLocalAssetsRoot(), relativePath);
  const relative = path.relative(root, target);
  return !relative || relative.startsWith("..") || path.isAbsolute(relative) ? null : target;
}

function localImageUrl(accountSlug, relativePath) {
  return `housemix-local://asset/${safeAccountSlug(accountSlug)}/${relativePath}`;
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "avif", "svg", "bmp", "tif", "tiff"];
const IMAGE_CACHE_CATEGORIES = [
  "geral", "diversas", "logos", "fundos", "selos", "capas", "apresentadores", "banners", "deezer",
  "player/logo-canal", "player/capa-canal", "player/thumb-canal", "player/capas-videos", "player/thumb-videos",
];
const PNG_MAGIC = Buffer.from([137,80,78,71,13,10,26,10]);
const isPng = bytes => bytes.length >= 24 && bytes.subarray(0,8).equals(PNG_MAGIC);
let imageDecoder = null;
let decoderReady = null;
let decoderUsers = 0;
async function convertImageToPng(bytes, mime = "") {
  if (isPng(bytes)) return bytes;
  // Native decoder first; Chromium canvas covers WebP, AVIF, GIF and SVG.
  if (!/svg/i.test(mime)) {
    const image = nativeImage.createFromBuffer(bytes);
    if (!image.isEmpty()) {
      const png = image.toPNG();
      if (isPng(png)) return png;
    }
  }
  if (!imageDecoder || imageDecoder.isDestroyed()) {
    imageDecoder = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } });
    imageDecoder.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    decoderReady = imageDecoder.loadURL("data:text/html,<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:\">");
  }
  decoderUsers++;
  try {
  await decoderReady;
  const data = "data:" + (mime || "image/webp") + ";base64," + bytes.toString("base64");
  const result = await imageDecoder.webContents.executeJavaScript(`(async () => {
    const img = new Image(); img.src = ${JSON.stringify(data)}; await img.decode();
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 64000000) throw Error("Invalid image size");
    const canvas = document.createElement("canvas"); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    canvas.getContext("2d").drawImage(img, 0, 0); return canvas.toDataURL("image/png").split(",")[1];
  })()`);
  const png = Buffer.from(result, "base64");
  if (!isPng(png)) throw Error("PNG conversion failed");
  return png;
  } finally {
    if (--decoderUsers === 0 && imageDecoder && !imageDecoder.isDestroyed()) { imageDecoder.destroy(); imageDecoder = null; decoderReady = null; }
  }
}
function mimeFromPath(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return "image/" + ({ jpg: "jpeg", svg: "svg+xml", tif: "tiff" }[ext] || ext);
}
async function writePng(target, bytes, mime) {
  const png = await convertImageToPng(bytes, mime);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  const temporary = target + "." + crypto.randomUUID() + ".tmp";
  try { await fs.promises.writeFile(temporary, png, { flag: "wx" }); await fs.promises.rename(temporary, target); }
  finally { await fs.promises.rm(temporary, { force: true }).catch(() => {}); }
}
async function ensurePngFile(source, target = source.replace(/\.[^.]+$/, ".png")) {
  try {
    if (fs.existsSync(target) && isPng(await fs.promises.readFile(target))) return target;
    await writePng(target, await fs.promises.readFile(source), mimeFromPath(source));
    return target;
  } catch { return null; }
}
const coordinatedImageDownload = createImageDownloadCoordinator(loadRemoteImage, () => nativeDownloads.joinedRequests++);

function cacheRemoteImage(sourceUrl, hint, accountSlug, forceRefresh = false) {
  const slug = safeAccountSlug(accountSlug);
  return coordinatedImageDownload(sourceUrl, hint, slug, forceRefresh, imageCategory(sourceUrl, hint));
}

async function loadRemoteImage(sourceUrl, hint, accountSlug, forceRefresh) {
  const safeSlug = safeAccountSlug(accountSlug);
  if (!safeSlug) return null;
  let parsed;
  try { parsed = new URL(sourceUrl); } catch { return null; }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const hostname = parsed.hostname.toLowerCase();
  const isSupabase = hostname.endsWith(".supabase.co") || hostname === "supabase.co";
  const isVmixImage = isSupabase && parsed.pathname.startsWith("/storage/v1/object/public/xml-files/vmix-live/");
  const allowed = isSupabase ||
    hostname === "deezer.com" || hostname.endsWith(".deezer.com") || hostname.endsWith(".dzcdn.net") ||
    hostname === "img.icons8.com" ||
    hostname.endsWith(".wikimedia.org") || hostname === "itunes.apple.com" || hostname.endsWith(".mzstatic.com") ||
    hostname.endsWith(".scdn.co") || hostname.endsWith(".spotifycdn.com");
  if (!allowed) return null;

  const category = imageCategory(sourceUrl, hint);
  const key = crypto.createHash("sha256").update(sourceUrl).digest("hex");
  const relativePath = `imagens/${category}/${key}.png`;
  const target = cachedImagePath(safeSlug, relativePath);
  let existingRelative = null;
  for (const oldCategory of new Set([category, ...IMAGE_CACHE_CATEGORIES])) {
    for (const ext of IMAGE_EXTENSIONS) {
      const source = cachedImagePath(safeSlug, `imagens/${oldCategory}/${key}.${ext}`);
      if (fs.existsSync(source) && await ensurePngFile(source, target)) { existingRelative = relativePath; break; }
    }
    if (existingRelative) break;
  }
  if (!existingRelative) for (const oldCategory of ["apresentadores","banners","fundos","programas","logos","geral"]) {
    for (const ext of IMAGE_EXTENSIONS) {
      const source = legacyCachedImagePath(`imagens/${oldCategory}/${key}.${ext}`);
      if (source && fs.existsSync(source) && await ensurePngFile(source,target)) { existingRelative = relativePath; break; }
    }
    if (existingRelative) break;
  }
  if (existingRelative && !forceRefresh) {
    nativeDownloads.cacheHits++;
    return localImageUrl(safeSlug, existingRelative);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    nativeDownloads.requests++;
    if (isSupabase) nativeSupabaseImages.supabaseImageRequests++;
    if (isVmixImage) nativeVmixImages.vmixImageRequests++;
    const response = await fetch(sourceUrl, {
      signal: controller.signal, redirect: "error",
      ...(isVmixImage ? { headers: { "User-Agent": "HouseMixDesktop-vMixImage/" + app.getVersion() } } : {}),
    });
    if (!response.ok) nativeDownloads.errors++;
    const finalHost = new URL(response.url).hostname.toLowerCase();
    const finalHostAllowed = finalHost.endsWith(".supabase.co") || finalHost === "supabase.co" ||
      finalHost === "deezer.com" || finalHost.endsWith(".deezer.com") || finalHost.endsWith(".dzcdn.net") ||
      finalHost === "img.icons8.com" ||
      finalHost.endsWith(".wikimedia.org") || finalHost === "itunes.apple.com" || finalHost.endsWith(".mzstatic.com") ||
      finalHost.endsWith(".scdn.co") || finalHost.endsWith(".spotifycdn.com");
    if (!finalHostAllowed) return existingRelative ? localImageUrl(safeSlug, existingRelative) : null;
    const contentType = response.headers.get("content-type")?.split(";")[0].toLowerCase() || "";
    if (!response.ok || !contentType.startsWith("image/")) return existingRelative ? localImageUrl(safeSlug, existingRelative) : null;
    if (!/^image\/(png|jpeg|webp|gif|avif|svg\+xml|bmp|tiff)$/.test(contentType)) return existingRelative ? localImageUrl(safeSlug, existingRelative) : null;
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 20 * 1024 * 1024) return existingRelative ? localImageUrl(safeSlug, existingRelative) : null;
    const bytes = Buffer.from(await response.arrayBuffer());
    nativeDownloads.bytes += bytes.length;
    if (isSupabase) nativeSupabaseImages.supabaseImageBytes += bytes.length;
    if (isVmixImage) nativeVmixImages.vmixImageBytes += bytes.length;
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) return existingRelative ? localImageUrl(safeSlug, existingRelative) : null;
    await writePng(target, bytes, contentType);
    return localImageUrl(safeSlug, relativePath);
  } catch {
    nativeDownloads.errors++;
    return existingRelative ? localImageUrl(safeSlug, existingRelative) : null;
  } finally { clearTimeout(timeout); }
}
async function saveLocalImage(accountSlug, input, contentType, hint = "") {
  const slug = safeAccountSlug(accountSlug);
  const bytes = input instanceof ArrayBuffer ? Buffer.from(input) : (Buffer.isBuffer(input) || input instanceof Uint8Array ? Buffer.from(input) : null);
  if (!slug || !bytes?.length || bytes.length > 20 * 1024 * 1024 || !/^image\/(png|jpeg|webp|gif|avif|svg\+xml|bmp|tiff)$/i.test(String(contentType).split(";")[0])) throw Error("Invalid local image payload");
  const key = crypto.createHash("sha256").update(bytes).digest("hex");
  const relative = `imagens/${imageCategory("", hint)}/${key}.png`;
  const target = cachedImagePath(slug, relative);
  if (!fs.existsSync(target) || !isPng(await fs.promises.readFile(target))) await writePng(target, bytes, contentType);
  return localImageUrl(slug, relative);
}
async function localImageFileUrl(localUrl, slug) {
  try {
    const parsed = new URL(localUrl);
    if (parsed.protocol !== "housemix-local:" || parsed.hostname !== "asset") return null;
    const [assetSlug, ...segments] = decodeURIComponent(parsed.pathname).replace(/^\//, "").split("/");
    if (assetSlug !== slug || !segments.length) return null;
    const source = cachedImagePath(slug, segments.join("/"));
    const png = await ensurePngFile(source);
    return png ? pathToFileURL(png).href : null;
  } catch { return null; }
}
async function cacheImageFileUrl(sourceUrl, hint, accountSlug) {
  const slug = safeAccountSlug(accountSlug);
  if (!slug || typeof sourceUrl !== "string") return null;
  const localUrl = sourceUrl.startsWith("housemix-local://") ? sourceUrl : await cacheRemoteImage(sourceUrl, hint, slug);
  return localUrl ? localImageFileUrl(localUrl, slug) : null;
}
async function getCachedImageFileUrl(sourceUrl, hint, accountSlug) {
  const slug = safeAccountSlug(accountSlug);
  if (!slug || typeof sourceUrl !== "string") return null;
  if (sourceUrl.startsWith("housemix-local://")) return localImageFileUrl(sourceUrl, slug);
  let parsed;
  try { parsed = new URL(sourceUrl); } catch { return null; }
  if (!["http:", "https:"].includes(parsed.protocol)) return null;
  const candidates = [sourceUrl];
  if (parsed.searchParams.has("v")) { parsed.searchParams.delete("v"); candidates.push(parsed.toString()); }
  const categories = new Set([imageCategory(sourceUrl, hint), ...IMAGE_CACHE_CATEGORIES]);
  for (const candidate of candidates) {
    const key = crypto.createHash("sha256").update(candidate).digest("hex");
    for (const category of categories) for (const ext of IMAGE_EXTENSIONS) {
      const source = cachedImagePath(slug, `imagens/${category}/${key}.${ext}`);
      if (!fs.existsSync(source)) continue;
      const png = await ensurePngFile(source);
      if (png) return pathToFileURL(png).href;
    }
  }
  return null;
}
async function pngOnlyXml(content, slug) {
  const refs = [...new Set(content.match(/(?:file:\/\/|housemix-local:\/\/|https?:\/\/)[^\s<>"']+?\.(?:webp|jpe?g|gif|avif|svg|bmp|tiff?)(?:[?#][^\s<>"']*)?(?=[\s<>"']|$)/gi) || [])];
  for (const raw of refs) {
    let converted = null;
    try {
      const url = raw.replace(/&amp;/gi, "&");
      if (url.startsWith("file:")) {
        const source = fileURLToPath(url);
        const root = path.resolve(accountAssetsRoot(slug), "imagens");
        const rel = path.relative(root, source);
        if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
          const png = await ensurePngFile(cachedImagePath(slug, "imagens/" + rel.split(path.sep).join("/")));
          if (png) converted = pathToFileURL(png).href;
        }
      } else converted = await getCachedImageFileUrl(url, "", slug);
    } catch {}
    content = content.split(raw).join(converted || "");
  }
  // Never publish a residual WebP path, including an unrecognized legacy path.
  return content.replace(/[^\s<>"']*\.webp(?:[?#][^\s<>"']*)?/gi, "");
}

// Local mode: the station's own images (local database) become PNG files the vMix can open.
async function localMediaFilesXml(content, slug) {
  const pattern = /(?:housemix:\/\/desktop)?\/__housemix_program_media\/([a-f0-9]{64})(?:\?[^\s<>"']*)?/g;
  const files = new Map();
  for (const [, hash] of content.matchAll(pattern)) {
    if (files.has(hash)) continue;
    let file = "";
    try {
      const target = path.join(accountAssetsRoot(slug), "imagens", "diversas", "studio-local", hash + ".png");
      if (!fs.existsSync(target)) {
        const image = await localMediaReader(hash);
        if (!image.mime.startsWith("image/")) throw new Error("not_an_image");
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await writePng(target, image.bytes, image.mime);
      }
      file = pathToFileURL(target).href;
    } catch (error) { console.warn("Local XML image", hash.slice(0, 8), error.message); }
    files.set(hash, file);
  }
  return content.replace(pattern, (_reference, hash) => files.get(hash));
}

async function ensureAccountLocalAssetFolders(accountSlug) {
  const root = accountAssetsRoot(accountSlug);
  const oldGeneral = path.join(root, "imagens", "geral");
  const diverseFolder = path.join(root, "imagens", "diversas");
  try {
    await fs.promises.access(oldGeneral);
    try { await fs.promises.access(diverseFolder); }
    catch { await fs.promises.rename(oldGeneral, diverseFolder); }
  } catch { /* No legacy folder to migrate. */ }
  await Promise.all([
    "xmls", "imagens/apresentadores", "imagens/banners", "imagens/fundos",
    "imagens/capas", "imagens/selos", "imagens/deezer", "imagens/logos", "imagens/diversas",
    "imagens/player/logo-canal", "imagens/player/capa-canal", "imagens/player/thumb-canal",
    "imagens/player/capas-videos", "imagens/player/thumb-videos"
  ].map((folder) => fs.promises.mkdir(path.join(root, folder), { recursive: true })));
  return root;
}

async function migrateAccountXmlToPng(slug) {
  const root = accountAssetsRoot(slug);
  const folder = path.join(root, "xmls");
  let files = [];
  try { files = await fs.promises.readdir(folder); } catch { return; }
  for (const name of files.filter(safeXmlName)) {
    try {
      const target = xmlFilePath(slug, name);
      const previous = await fs.promises.readFile(target, "utf8");
      const next = await pngOnlyXml(previous, slug);
      if (next !== previous) await writeXmlIfChanged(target, next);
    } catch (error) { console.warn("Local XML PNG migration:", name, error.message); }
  }
}

async function initializeLocalAssetFolders() {
  await fs.promises.mkdir(getLocalAssetsRoot(), { recursive: true });
  // Never rewrite existing XML merely because the desktop was updated.
  if (process.env.HOUSEMIX_MIGRATE_XML_PNG_APPROVED !== "true") return;
  const accounts = await fs.promises.readdir(getLocalAssetsRoot(), { withFileTypes: true });
  for (const account of accounts) {
    if (account.isDirectory() && account.name !== "imagens" && safeAccountSlug(account.name)) await migrateAccountXmlToPng(account.name);
  }
}

function configureDesktopIpc() {
  const localEnv = primarySession ? {...process.env,...sessionEnv(primarySession)} : workstationEnvironment(pairedWorkstation, process.env);
  // Local mode writes the station's XML in the same folders the vMix reads online (radiofm and
  // radiofm991). The renderer reports them once it knows the station name; until then, and on
  // computers without that name, the station's own local folder is used, as before.
  let localStationName = null, localXmlTargets = null;
  const localXmlRefresh = new Set();
  const stationXmlFolders = () => {
    const slug = safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG);
    return localXmlTargets ?? (slug ? [slug] : []);
  };
  const vmixExecutor = createVmixExecutor({
    windowAlive: id => BrowserWindow.getAllWindows().some(win => !win.isDestroyed() && win.webContents.id === id && isVmixControlWindow(win)),
    mainId: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.id : null),
  });
  ipcMain.handle("housemix:vmix-executor", (event, ready) => {
    if (!isTrustedDesktopRenderer(event)) throw new Error("untrusted_renderer");
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || !isVmixControlWindow(win)) return false;
    const id = event.sender.id;
    vmixExecutor.ready(id, ready === true);
    if (ready === true) event.sender.once("destroyed", () => vmixExecutor.closed(id));
    return true;
  });
  // Online keeps its behaviour; only the local House Mix coordinates its two vMix screens.
  ipcMain.handle("housemix:vmix-claim", (event, key, release) => {
    if (!isTrustedDesktopRenderer(event)) throw new Error("untrusted_renderer");
    if (!localWorkspace) return true;
    // The schedule fires on the principal only, so a second computer never repeats a command. Buttons work on both.
    if (pairedWorkstation) return false;
    return vmixExecutor.claim(event.sender.id, key, release === true);
  });
  ipcMain.handle("housemix:open-vmix-control", (event) => {
    if (!isTrustedDesktopRenderer(event) || !localWorkspace) throw new Error("untrusted_renderer");
    const existing = (openingVmixControl && !openingVmixControl.isDestroyed() ? openingVmixControl : null) ??
      BrowserWindow.getAllWindows().find(isVmixControlWindow);
    if (existing) {
      if (existing.isMinimized()) existing.restore();
      existing.show(); keepVmixControlAbove(existing); existing.focus();
      return true;
    }
    openRestoredVmixControl();
    return true;
  });
  // The song on air also reaches the vMix Control window, which has no music login of its own.
  // P on the principal, S1, S2… on the secondaries.
  let stationBadge = null;
  let lastLocalMusic = null;
  const forwardLocalMusic = payload => {
    lastLocalMusic = payload;
    if (payload) opening?.song();
    for (const win of BrowserWindow.getAllWindows()) {
      if (isVmixControlWindow(win)) try { win.webContents.send("housemix:local-music-update", payload); } catch {}
    }
  };
  const isStationXmlFolder = folder => localWorkspace && safeAccountSlug(folder) !== null &&
    (safeAccountSlug(folder) === safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG) || stationXmlFolders().includes(safeAccountSlug(folder)));
  let provisioning = false, linking = false;
  const provisioner = path.join(path.dirname(path.dirname(resolveLocalApiHostPath())),
    "provisioner", "HouseMix.OfflineFirst.Provisioner.exe");
  const prepareStationLan = () => new Promise((resolve, reject) => {
    execFile(provisioner, ["--prepare-station-lan"], { windowsHide: true, timeout: 20_000 },
      error => error ? reject(new Error("station_lan_setup_failed")) : resolve());
  });
  const canProvision = () => process.platform === "win32" && app.isPackaged && !isLocutor && !isProgramsHomologation && !pairedWorkstation &&
    !hasProvisionedDatabase(process.env) && fs.existsSync(provisioner) &&
    fs.existsSync(path.join(path.dirname(path.dirname(provisioner)), "postgres", "bin", "initdb.exe"));
  const requireSetupRenderer = event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
  };
  // One local login for the whole app: the login screen (or the package load) signs in once; Música no Ar,
  // Programas, vMix and the rest get their sessions from it, without asking again.
  ipcMain.handle("housemix:local-account", async(event,operation,args)=>{
    requireSetupRenderer(event);
    // A secondary has no database: the same login screen signs in to the principal's, over the station network.
    if(pairedWorkstation&&event.sender===mainWindow?.webContents){
      if(operation==="status")return {available:true,secondary:true,team:pairedWorkstation.team??null,keyCheck:false,signedIn:!!localSession,email:localSession?.email??null,local:true};
      if(operation==="sign-out"){clearLocalSession();return {ok:true};}
      if(operation!=="sign-in")throw Error("secondary-reset");
      localSessionRemember=args?.remember!==false;
      let result;
      try{
        const api=createLocalProgramApi(localEnv);
        result=await api.session({email:args?.email,password:args?.password,remember:true});
        if(result.token)void api.logout(result.token).catch(()=>{});
      }catch(error){
        const code=String(error?.message??"");
        writeLocalServerLog(`secondary login failed reason=${String(error?.code??code).replace(/[^A-Za-z0-9_.-]/g,"").slice(0,60)}`);
        if(code==="local_login_locked")throw Error("local-login-locked");
        if(code==="invalid_credentials"||code==="invalid_local_credentials")throw Error("local-login");
        if(code==="team_other_access")throw Error("secondary-other-access");
        if(code==="invalid_device_credentials")throw Error("secondary-revoked");
        throw Error("secondary-unreachable");
      }
      if(typeof result.resume!=="string")throw Error("secondary-unreachable");
      localSession={resume:result.resume,email:result.user?.email??args.email};
      writeLocalSession(localSession,false);
      return {ok:true};
    }
    if(!activation||event.sender!==mainWindow?.webContents)throw Error("local_account_unavailable");
    if(operation==="status"){
      const info=await activation.handle(mainWindow,"local-account");
      return {available:info.available,keyCheck:info.keyCheck,signedIn:!!localSession,email:localSession?.email??info.email??null,local:localWorkspace};
    }
    if(operation==="sign-in"){
      localSessionRemember=args?.remember!==false;
      try{await activation.handle(mainWindow,"local-login",{email:args?.email,password:args?.password});}
      catch(error){
        // "Esqueci a senha": the master makes a provisional one in Nexo's site. It only opens this station, in its own principal, once.
        if(error.message!=="local-login")throw error;
        const {deviceId,deviceName}=getDesktopDeviceIdentity(app.getPath("userData")),who={email:String(args?.email??"").trim().toLowerCase(),password:args?.password,computer:deviceId};
        const known=await nexoAccess.check(who).catch(()=>null);
        if(known?.state!=="ok")throw error;
        await activation.setPassword(known.owner,args.password).catch(()=>{throw error;});
        await activation.handle(mainWindow,"local-login",{email:args.email,password:args.password});
        void nexoAccess.finish({...who,name:deviceName}).catch(()=>{});
      }
      // From the online screen: the local workspace opens with this session (kept once if not remembered).
      if(!localWorkspace){if(!localSessionRemember)writeLocalSession(localSession,true);setTimeout(()=>{app.relaunch();app.exit(0);},500);return {ok:true,relaunching:true};}
      return {ok:true};
    }
    if(operation==="sign-out"){clearLocalSession();return {ok:true};}
    if(operation==="package-choose")return activation.handle(mainWindow,"package-choose");
    if(operation==="reset-password"){
      const result=await activation.handle(mainWindow,"reset-password",{key:args?.key,password:args?.password});
      clearLocalSession();
      return result;
    }
    throw Error("invalid_local_account_operation");
  });
  ipcMain.handle("housemix:station-activation", async(event,action,args)=>{
    assertStationActivationRequest(action,args);
    // The emergency package opens the final switch to every station; the service still asks the person to confirm.
    const fromPackage=args?.package===true;
    requireSetupRenderer(event);
    if(!activation||event.sender!==mainWindow?.webContents||localWorkspace)throw Error("activation_unavailable");
    const result=await activation.handle(mainWindow,action,args);
    // Opened in local mode: restart into the local workspace (it asks once more which environment to open).
    if(fromPackage&&action==="activate"&&(await activation.status(args.owner))?.active){
      setTimeout(()=>{app.relaunch();app.exit(0);},800);
      return {relaunching:true};
    }
    return result;
  });
  ipcMain.handle("housemix:can-pair-workstation", (event, recovery) => {
    requireSetupRenderer(event);
    return Boolean(workstationPairing && Boolean(pairedWorkstation) === (recovery === true));
  });
  ipcMain.handle("housemix:pair-workstation", async (event, code) => {
    requireSetupRenderer(event);
    if (!workstationPairing || provisioning) throw new Error("workstation_pairing_unavailable");
    const link = stationLink.decodeLink(code);
    provisioning = true;
    try {
      const parent = BrowserWindow.fromWebContents(event.sender);
      // A computer that already has a station of its own only changes after the person confirms; its data stays kept.
      if (!pairedWorkstation && hasProvisionedDatabase(process.env)) {
        const loaded = Boolean((await activation?.handle(mainWindow, "local-account").catch(() => null))?.available);
        if (loaded) {
          const confirmation = await dialog.showMessageBox(parent, {
            type: "question", title: "Computador secundário",
            message: "Este computador já tem o banco de uma rádio. Usar o banco do computador principal no lugar dele?",
            detail: "Nada é apagado: o banco deste computador fica guardado e volta a ser usado se ele for desligado do principal.",
            buttons: ["Usar o banco do principal", "Cancelar"], defaultId: 1, cancelId: 1,
          });
          if (confirmation.response !== 0) return false;
        }
      }
      const label = require("node:os").hostname().replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 120) || "Computador secundário";
      try { await workstationPairing.pair({ ...link, label, replacePrevious: Boolean(pairedWorkstation) }); }
      catch (error) {
        writeLocalServerLog(`secondary link failed reason=${String(error?.code ?? error?.message ?? "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60)}`);
        if (/refused|mismatch|receipt/.test(error?.message ?? "")) throw new Error("station_link_refused");
        throw new Error("station_link_unreachable");
      }
      clearLocalSession();
      if (!pairedWorkstation) await stopLocalRuntime()?.catch?.(() => {});
      setTimeout(() => { app.relaunch(); app.exit(0); }, 500);
      return true;
    } finally {
      provisioning = false;
    }
  });
  // Opens the station's network in this computer (the principal), so other computers can be linked to it.
  async function openStationNetwork(parent) {
    const certificatePath = path.join(localRuntimeRoot(), "station-lan-certificate.pem");
    // Creates the station identity, or replaces one that no computer can trust; otherwise nothing changes.
    if (app.isPackaged || !fs.existsSync(certificatePath)) await prepareStationLan();
    const entry = await fs.promises.lstat(certificatePath);
    if (!entry.isFile() || entry.size > 16_384) throw new Error("invalid_station_certificate");
    const certificate = await fs.promises.readFile(certificatePath, "utf8");
    let address = await stationLink.openAddress(certificate);
    if (!address) {
      const closed = process.platform === "win32" ? await stationLink.publicNetworks().catch(() => []) : [];
      if (closed.length) {
        const confirmation = await dialog.showMessageBox(parent, {
          type: "question", title: "Rede da rádio",
          message: "O Windows marcou a rede deste computador como pública e por isso bloqueia o outro computador. Marcar como rede particular?",
          detail: "O Windows vai pedir a permissão de administrador. Confirme só se esta for a rede da rádio.",
          buttons: ["Marcar como particular", "Cancelar"], defaultId: 1, cancelId: 1,
        });
        if (confirmation.response !== 0) throw new Error("station_link_network_public");
        await stationLink.makeNetworksPrivate(closed).catch(() => { throw new Error("station_link_network_public"); });
      }
      // The local server checks the network every 30 seconds and opens it by itself.
      address = await stationLink.waitForAddress(certificate);
    }
    if (!address) throw new Error("station_link_network_closed");
    return { certificate, address };
  }
  ipcMain.handle("housemix:station-link", async (event, operation) => {
    requireSetupRenderer(event);
    if (!localWorkspace || event.sender !== mainWindow?.webContents) throw new Error("station_link_unavailable");
    const api = createLocalProgramApi(localEnv), token = programSessions.get(event.sender);
    if (!api || !token) throw new Error("invalid_local_session");
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (operation === "list") return { ...(await api.computers(token)), secondary: Boolean(pairedWorkstation) };
    if (operation === "unlink") {
      if (!pairedWorkstation) throw new Error("station_link_unavailable");
      const confirmation = await dialog.showMessageBox(parent, {
        type: "question", title: "Computador secundário", message: "Desligar este computador do principal?",
        detail: "Os dados da rádio continuam no computador principal. Para ligar de novo será preciso um código novo.",
        buttons: ["Desligar do principal", "Cancelar"], defaultId: 1, cancelId: 1,
      });
      if (confirmation.response !== 0) return false;
      await workstationPairing.remove();
      clearLocalSession();
      setTimeout(() => { app.relaunch(); app.exit(0); }, 500);
      return true;
    }
    if (operation && typeof operation === "object" && operation.revoke) {
      const confirmation = await dialog.showMessageBox(parent, {
        type: "question", title: "Computador secundário", message: "Remover este computador secundário?",
        detail: "Ele deixa de acessar o banco da rádio. Nenhum dado é apagado.",
        buttons: ["Remover", "Cancelar"], defaultId: 1, cancelId: 1,
      });
      return confirmation.response === 0 ? api.revokeComputer(token, operation.revoke) : false;
    }
    if (operation !== "create" || !api.loopback) throw new Error("station_link_unavailable");
    if (linking) throw new Error("station_link_busy");
    linking = true;
    try {
      const { certificate, address } = await openStationNetwork(parent);
      // The server may have restarted to open the network: a fresh session signs the invite.
      const session = await api.session({ resume: localSession?.resume });
      const invite = await api.inviteWorkstation(session.token).finally(() => void api.logout(session.token).catch(() => {}));
      const code = stationLink.encodeLink({ invite: invite.enrollment_token, address, certificate });
      require("electron").clipboard.writeText(code);
      return { code, address, expiresAt: invite.expires_at };
    } catch (error) {
      writeLocalServerLog(`station link failed reason=${String(error?.code ?? error?.message ?? "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60)}`);
      throw error;
    } finally { linking = false; }
  });
  ipcMain.handle("housemix:team-access", async (event, value) => {
    requireSetupRenderer(event);
    if (!localWorkspace || event.sender !== mainWindow?.webContents) throw new Error("team_unavailable");
    const api = createLocalProgramApi(localEnv), token = programSessions.get(event.sender);
    if (!api || !token) throw new Error("invalid_local_session");
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (value?.op === "network") {
      // Only the principal opens the network; from a secondary it is already open.
      if (!api.loopback) return { open: true };
      const file = path.join(localRuntimeRoot(), "station-lan-certificate.pem");
      if (value.open !== true) return { open: fs.existsSync(file) && Boolean(await stationLink.openAddress(await fs.promises.readFile(file, "utf8")).catch(() => null)) };
      if (linking) throw new Error("station_link_busy");
      linking = true;
      try { await openStationNetwork(parent); return { open: true }; } finally { linking = false; }
    }
    const question = value?.op === "password" && !value.password ? { message: "Criar outra senha para este acesso?", detail: "A senha atual deixa de valer. Quem já está ligado continua abrindo normalmente.", yes: "Criar outra" }
      : value?.op === "remove" ? { message: "Remover o acesso deste aparelho?", detail: "Ele deixa de abrir o House Mix desta rádio. Nenhum dado é apagado.", yes: "Remover" } : null;
    if (question) {
      const { response } = await dialog.showMessageBox(parent, { type: "question", title: "Equipe e acessos", message: question.message, detail: question.detail, buttons: [question.yes, "Cancelar"], defaultId: 1, cancelId: 1 });
      if (response !== 0) return false;
    }
    return api.team(token, value);
  });
  // First access of this computer (first-access.cjs): the House Mix finds out if it is a secondary or the principal.
  const nexoAccess = createNexoAccess();
  const computerName = () => require("node:os").hostname().replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 120) || "Computador";
  const restart = () => setTimeout(() => { app.relaunch(); app.exit(0); }, 500);
  const firstAccess = createFirstAccess({
    site: nexoAccess, join: joinTeam, label: computerName, log: writeLocalServerLog, device: () => getDesktopDeviceIdentity(app.getPath("userData")),
    async confirmReplace() {
      if (pairedWorkstation || !hasProvisionedDatabase(process.env) || !(await activation?.handle(mainWindow, "local-account").catch(() => null))?.available) return true;
      const { response } = await dialog.showMessageBox(mainWindow, { type: "question", title: "House Mix",
        message: "Este computador já tem o banco de uma rádio. Usar o banco do computador principal no lugar dele?",
        detail: "Nada é apagado: o banco deste computador fica guardado.", buttons: ["Usar o banco do principal", "Cancelar"], defaultId: 1, cancelId: 1 });
      return response === 0;
    },
    adopt: profile => workstationPairing.adopt(profile),
    async open(profile, { email, password }) {
      const api = createLocalProgramApi(workstationEnvironment(profile, process.env)), session = await api.session({ email, password, remember: true });
      return { api, token: session.token, resume: session.resume };
    },
    remember(session) { clearLocalSession(); localSessionRemember = true; writeLocalSession(session, false); },
    relaunch(kind) { void (async () => { if (kind === "secondary") await stopLocalRuntime()?.catch?.(() => {}); restart(); })(); },
    principal: {
      async disks(owner) { const state = await activation.status(owner); return { disks: state.disks, drive: state.chosenDrive ?? state.recommended, minFree: state.minFree, ready: state.state !== "partial" && state.state !== "other" }; },
      // A second try after a stop: the disk was already chosen and its folders exist.
      choose: async (owner, drive) => { if ((await activation.status(owner)).state === "new") await activation.handle(mainWindow, "choose", { owner, drive }); },
      create: value => activation.create(value),
      progress: async owner => (await activation.status(owner)).progress ?? null,
      network: () => openStationNetwork(mainWindow),
    },
  });
  ipcMain.handle("housemix:first-access", async (event, op, value) => {
    requireSetupRenderer(event);
    if (op === "available") return Boolean(workstationPairing && !pairedWorkstation && activation && !localWorkspace && event.sender === mainWindow?.webContents);
    if (!workstationPairing || pairedWorkstation || localWorkspace || provisioning || event.sender !== mainWindow?.webContents) throw new Error("access_unavailable");
    return firstAccess.handle(String(op), value ?? {});
  });
  ipcMain.handle("housemix:can-provision-server", event => {
    requireSetupRenderer(event);
    return canProvision();
  });
  ipcMain.handle("housemix:provision-server", async (event, value) => {
    requireSetupRenderer(event);
    const station = typeof value === "string" ? value.trim() : "";
    if (!station || station.length > 160 || /[\p{Cc}\p{Cf}]/u.test(station)) throw new Error("invalid_station_name");
    if (provisioning || !canProvision()) throw new Error("server_provisioning_unavailable");
    provisioning = true;
    try {
      const confirmation = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
        type: "question", title: "Servidor local do House Mix",
        message: `Preparar este computador como servidor local de ${station}?`,
        detail: "O House Mix criará uma instância PostgreSQL exclusiva nesta conta Windows.",
        buttons: ["Preparar servidor", "Cancelar"], defaultId: 1, cancelId: 1,
        checkboxLabel: "Permitir o pareamento de estações na rede privada da rádio",
        checkboxChecked: false,
      });
      if (confirmation.response !== 0) return false;
      await new Promise((resolve, reject) => {
        execFile(provisioner, ["--managed", station], { windowsHide: true, timeout: 300_000 },
          error => error ? reject(new Error("server_provisioning_failed")) : resolve());
      });
      if (confirmation.checkboxChecked) {
        try {
          await prepareStationLan();
        } catch {
          await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
            type: "warning", title: "Rede local do House Mix",
            message: "Não foi possível preparar a identidade de rede. O servidor local continuará disponível neste computador.",
          });
        }
      }
      void startLocalRuntime();
      return true;
    } finally {
      provisioning = false;
    }
  });
  ipcMain.handle("housemix:local-server-status", event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    return localRuntime.status();
  });
  ipcMain.handle("housemix:local-server-problem", event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    return localServerProblem;
  });
  ipcMain.handle("housemix:local-server-detail", event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    return localRuntime.detail();
  });
  ipcMain.handle("housemix:local-server-repair", event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    if (activation?.isBusy()) throw new Error("activation_busy");
    return localRuntime.repairNow();
  });
  ipcMain.handle("housemix:local-server-diagnostic", event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    return saveLocalServerDiagnostic();
  });
  // After the offline mode is confirmed: the operator restarts House Mix to open it.
  ipcMain.handle("housemix:restart-desktop", event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    if (activation?.isBusy()) throw new Error("activation_busy");
    app.relaunch();
    app.quit();
    return true;
  });
  // The video editor: its programs come with the installer, and the renders keep going with the page closed.
  const videoEditor = () => {
    if (videoStudio) return videoStudio;
    const runtime = path.join(app.isPackaged ? process.resourcesPath : __dirname, "runtime"), node = path.join(runtime, "node", process.platform === "win32" ? "node.exe" : "node");
    const directory = path.join(app.getPath("userData"), "editor-de-video"), owner = () => mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const tools = require("./video-tools.cjs").createVideoTools({ bundled: process.env.HOUSEMIX_VIDEO_TOOLS || path.join(runtime, "video"), writable: path.join(directory, "programas"), node, log: writeLocalServerLog });
    videoStudio = require("./video-editor.cjs").createVideoEditor({ directory, videos: app.getPath("videos"), tools, log: message => writeLocalServerLog("video editor " + message),
      publish: value => { if (owner()) mainWindow.webContents.send("housemix:video-editor-news", value); },
      dialogs: {
        open: async () => (await dialog.showOpenDialog(owner(), { title: "Vídeo do computador", properties: ["openFile"], filters: [{ name: "Vídeos", extensions: ["mp4", "mov", "mkv", "avi", "wmv", "mts", "m2ts", "ts", "webm", "m4v", "mpg", "mpeg"] }] })).filePaths[0],
        folder: async current => (await dialog.showOpenDialog(owner(), { title: "Pasta dos cortes", defaultPath: fs.existsSync(current) ? current : undefined, properties: ["openDirectory", "createDirectory"] })).filePaths[0],
        save: async name => (await dialog.showSaveDialog(owner(), { title: "Salvar o vídeo", defaultPath: path.join(app.getPath("downloads"), name), filters: [{ name: "Vídeo MP4", extensions: ["mp4"] }] })).filePath,
        show: file => shell.showItemInFolder(file),
      } });
    videoStudio.start();
    return videoStudio;
  };
  if (localWorkspace && fs.existsSync(path.join(app.getPath("userData"), "editor-de-video", "editor.json"))) setTimeout(() => { try { videoEditor(); } catch (error) { writeLocalServerLog("video editor not started: " + error.message); } }, 60_000).unref();
  ipcMain.handle("housemix:video-editor", (event, operation, value) => {
    if (!isTrustedDesktopRenderer(event) || event.sender !== mainWindow?.webContents) throw new Error("untrusted_renderer");
    return videoEditor().run(operation, value);
  });
  ipcMain.handle("housemix:open-external", async (_event, rawUrl) => {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:" || !isAllowedExternalUrl(url.toString())) return false;
      await shell.openExternal(url.toString());
      return true;
    } catch { return false; }
  });
  ipcMain.handle("housemix:local-ai", (_event, request) => generateLocalText(request));
  ipcMain.handle("housemix:local-transcribe", (_event, streamUrl) => transcribeLocalAudio(streamUrl));
  ipcMain.handle("housemix:local-transcripts-read", (_event, stationId) =>
    listTranscriptions(app.getPath("userData"), stationId));
  ipcMain.handle("housemix:local-transcripts-append", (_event, stationId, content, start, end) =>
    appendTranscription(app.getPath("userData"), stationId, content, start, end));
  const musicRuntimes = new WeakMap();
  const operationalMusic = (!isProgramsHomologation || localWorkspace) && !isLocutor && localEnv.HOUSEMIX_ENABLE_LOCAL_MUSIC === "true" && localEnv.HOUSEMIX_MUSIC_OPERATIONAL_APPROVED === "true";
  const authorizeMusicSource = (event, stationId) => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    if (!operationalMusic && !localWorkspace) return;
    if (stationId !== localEnv.HOUSEMIX_MUSIC_SOURCE_OWNER_ID?.toLowerCase() ||
        !musicRuntimes.get(event.sender)?.runtime.canCapture()) throw new Error("local_music_primary_required");
  };
  // Electron-native station files: explicit selection ONCE, then reconnect on every start.
  ipcMain.handle("housemix:music-source", (event, stationId) => {
    authorizeMusicSource(event, stationId);
    return getLocalMusicSources().getSource(stationId);
  });
  ipcMain.handle("housemix:music-pick", async (event, stationId) => {
    authorizeMusicSource(event, stationId);
    getLocalMusicSources().getSource(stationId); // validates station before dialog
    const parent = BrowserWindow.fromWebContents(event.sender);
    const picker = await dialog.showOpenDialog(parent || mainWindow, {
      title: "Selecionar arquivo de automação da rádio",
      properties: ["openFile"],
      filters: [{ name: "Automação XML / TXT", extensions: ["xml", "txt", "log", "nowplaying"] }],
    });
    if (picker.canceled || picker.filePaths.length !== 1) return null;
    authorizeMusicSource(event, stationId);
    return getLocalMusicSources().savePickedSource(stationId, picker.filePaths[0]);
  });
  ipcMain.handle("housemix:music-read", async (event, stationId) => {
    authorizeMusicSource(event, stationId);
    const file = await getLocalMusicSources().read(stationId);
    authorizeMusicSource(event, stationId);
    return file;
  });
  const trustedRoteiro = (event) => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
  };
  ipcMain.handle("housemix:roteiro-source", (event, id) => {
    trustedRoteiro(event); return getLocalRoteiroSources().getSource(id);
  });
  ipcMain.handle("housemix:roteiro-pick", async (event, id) => {
    trustedRoteiro(event); getLocalRoteiroSources().getSource(id);
    const picker = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) || mainWindow, {
      title: "Selecionar XML do roteiro", properties: ["openFile"], filters: [{name: "Roteiro XML", extensions: ["xml"]}]
    });
    if (picker.canceled || picker.filePaths.length !== 1) return null;
    if (path.extname(picker.filePaths[0]).toLowerCase() !== ".xml") throw new Error("Selecione um arquivo XML.");
    return getLocalRoteiroSources().savePickedSource(id, picker.filePaths[0]);
  });
  ipcMain.handle("housemix:roteiro-read", (event, id) => {
    trustedRoteiro(event); return getLocalRoteiroSources().read(id);
  });
  const credentialPath = () => path.join(app.getPath("userData"), "remembered-login.enc");
  const trustedLogin = (event) => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    const route = new URL(event.sender.getURL()).pathname;
    if (!["/", "/user/login"].includes(route)) throw new Error("invalid_login_route");
  };
  ipcMain.handle("housemix:remember-login", async (event, operation, credentials) => {
    trustedLogin(event);
    const target = credentialPath();
    if (operation === "clear") { await fs.promises.rm(target, { force: true }); return null; }
    if (process.platform !== "win32" || !safeStorage.isEncryptionAvailable()) throw new Error("secure_storage_unavailable");
    if (operation === "read") {
      try { return JSON.parse(safeStorage.decryptString(await fs.promises.readFile(target))); }
      catch (error) { if (error.code === "ENOENT") return null; throw error; }
    }
    if (operation !== "save" || typeof credentials?.email !== "string" || typeof credentials?.password !== "string" || credentials.email.length > 320 || credentials.password.length > 4096) throw new Error("invalid_credentials");
    await fs.promises.writeFile(target, safeStorage.encryptString(JSON.stringify(credentials)), { mode: 0o600 });
    return null;
  });
  ipcMain.handle("housemix:app-version", () => app.getVersion());
  // Native identity is stable per installation; never use a browser-generated ID.
  ipcMain.handle("housemix:device-identity", (event) => {
    if (!isTrustedDesktopRenderer(event)) throw new Error("untrusted_renderer");
    return getDesktopDeviceIdentity(app.getPath("userData"));
  });
  ipcMain.handle("housemix:lan-role-get", (_event, stationId) => readStationRole(app.getPath("userData"), stationId));
  ipcMain.handle("housemix:lan-role-set", (_event, stationId, role) => {
    const status = writeStationRole(app.getPath("userData"), stationId, role);
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("housemix:lan-role-changed", {stationId,...status});
    }
    return status;
  });
  ipcMain.handle("housemix:get-start-with-windows", () => {
    const preferences = readDesktopPreferences();
    const supported = applyStartWithWindows(preferences.startWithWindows);
    return { enabled: preferences.startWithWindows, supported };
  });
  ipcMain.handle("housemix:set-start-with-windows", (_event, enabled) => {
    if (typeof enabled !== "boolean") throw new Error("Invalid startup preference");
    const supported = applyStartWithWindows(enabled);
    if (!supported) return { enabled: false, supported };
    saveDesktopPreferences({ ...readDesktopPreferences(), startWithWindows: enabled });
    return { enabled, supported };
  });
  ipcMain.handle("housemix:update-status", () => latestUpdateStatus);
  ipcMain.handle("housemix:download-update", async () => {
    if (!desktopAutoUpdater || latestUpdateStatus.status !== "available") return false;
    latestUpdateStatus = { ...latestUpdateStatus, status: "downloading", percent: 0 };
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("housemix:update-status", latestUpdateStatus);
    try {
      await desktopAutoUpdater.downloadUpdate();
      return true;
    } catch {
      return false;
    }
  });
  // Downloads: the installers kept in this computer, going back to one of them and the automatic update switch.
  ipcMain.handle("housemix:versions", async (event, value) => {
    requireSetupRenderer(event);
    const versions = require("./versions.cjs"), folder = versions.folderOf(app.getPath("exe")), data = app.getPath("userData");
    if (value?.op === "list") return { current: app.getVersion(), kept: versions.stored(folder), paused: versions.paused(data) };
    if (value?.op === "resume") { versions.setPaused(data, false); void checkForDesktopUpdate(); return true; }
    const file = versions.fileOf(folder, String(value?.version ?? ""));
    if (!file) throw new Error("version_not_kept");
    if (value.op === "save") {
      const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), { title: "Salvar o instalador", defaultPath: path.join(app.getPath("downloads"), path.basename(file)), filters: [{ name: "Instalador", extensions: ["exe"] }] });
      if (canceled || !filePath) return false;
      await fs.promises.copyFile(file, filePath);
      return true;
    }
    if (value.op !== "change" || value.version === app.getVersion()) throw new Error("invalid_version_operation");
    if (process.platform !== "win32" || !app.isPackaged || activation?.isBusy() || installingDownloadedUpdate) throw new Error("version_change_unavailable");
    installingDownloadedUpdate = true;
    const wasPaused = versions.paused(data);
    try {
      await vmixRunner.drain();
      try { saveVmixUpdateRestore(data, value.version, BrowserWindow.getAllWindows().some(isVmixControlWindow)); } catch { /* the vMix Control opens by hand */ }
      if (versions.compare(value.version, app.getVersion()) < 0) versions.setPaused(data, true);
      if (localRuntime.active() && !isQuitting) { isQuitting = true; await localRuntime.quit().catch(() => {}); }
      require("./update-progress.cjs").startInstallScreen({ exe: app.getPath("exe"), version: value.version });
      await versions.runInstaller(file);
      isQuitting = true;
      setTimeout(() => app.quit(), 400);
      return true;
    } catch (error) {
      installingDownloadedUpdate = false; isQuitting = false; versions.setPaused(data, wasPaused);
      writeLocalServerLog(`version change failed reason=${String(error?.code ?? error?.message ?? "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60)}`);
      throw new Error("version_change_failed");
    }
  });
  ipcMain.handle("housemix:install-update", async (event) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
        !isTrustedDesktopRenderer(event) || installingDownloadedUpdate || updateScreen) return false;
    if (!updateDownloaded && latestUpdateStatus.status !== "available") return false;
    const version = latestUpdateStatus.version;
    // Closing this question gives the focus back to the window, and that used to start a new search in the middle: the answer was lost.
    askingUpdate = true;
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "question", buttons: ["Agora não", "Atualizar agora"], defaultId: 0, cancelId: 0,
      message: "Atualizar o House Mix para a versão " + version + "?",
      detail: "Você continua trabalhando enquanto baixa. Quando terminar, o House Mix fecha, instala e abre de novo. Escolha um horário seguro para a emissora."
    }).finally(() => { setTimeout(() => { askingUpdate = false; }, 3000); });
    if (response !== 1 || updateScreen || installingDownloadedUpdate) return false;
    if (!latestUpdateStatus.version) latestUpdateStatus = { status: updateDownloaded ? "downloaded" : "available", version, percent: 0 };
    writeLocalServerLog("update asked version=" + latestUpdateStatus.version);
    return updateWithScreen();
  });
  ipcMain.handle("housemix:assets-init", (_event, slug) => ensureAccountLocalAssetFolders(slug));
  const programSessions = new WeakMap();
  // One reader for every image of the station (screens, XML files, gallery).
  const stationMedia = createStationMediaCache({
    read: (token, sha) => createLocalProgramApi(localEnv).media(token, sha),
    directory: pairedWorkstation ? path.join(app.getPath("userData"), "station-media") : null,
  });
  if (localWorkspace) localMediaReader = createLocalMediaReader({
    session: () => (mainWindow && !mainWindow.isDestroyed() ? programSessions.get(mainWindow.webContents) : undefined),
    read: stationMedia,
  });
  const studioFeeds = new WeakMap();
  const programLoginAttempts = new WeakMap();
  const programWatches = new WeakMap();
  const scriptWatches = new WeakMap();
  const commercialWatches = new WeakMap();
  // Local mode never stops because a session ended (computer asleep, long broadcast): the station signs in
  // again with its remembered login, its live updates are reopened and the request is repeated once.
  const stationLogins = new WeakMap();
  const sessionEnded = error => /^(?:invalid_local_session|local_session_closed)$/.test(error?.message ?? "");
  const renewStation = event => {
    const sender = event.sender;
    if (!stationLogins.has(sender)) {
      const watching = [[programWatches, "watch"], [scriptWatches, "script-watch"], [commercialWatches, "commercial-watch"]]
        .filter(([map]) => map.has(sender)).map(([, operation]) => operation);
      const work = (async () => {
        await handleLocalPrograms(event, "login", { station: true });
        for (const operation of watching) await handleLocalPrograms(event, operation).catch(() => {});
        writeLocalServerLog("station session renewed");
      })().finally(() => stationLogins.delete(sender));
      stationLogins.set(sender, work);
    }
    return stationLogins.get(sender);
  };
  const watchEnded = (event, reason) => {
    if (reason !== "invalid_local_session" || !localWorkspace || !localSession?.resume || event.sender.isDestroyed()) return;
    void renewStation(event).catch(() => {});
  };
  ipcMain.handle("housemix:local-programs", async (event, operation, value) => {
    const pending = stationLogins.get(event.sender);
    if (pending && !["login", "logout", "status"].includes(operation)) await pending.catch(() => {});
    const before = programSessions.get(event.sender);
    try { return await handleLocalPrograms(event, operation, value); }
    catch (error) {
      if (["write", "commercial-save", "commercial-upload", "script-save"].includes(operation)) {
        writeLocalServerLog(`save failed op=${operation}${typeof value?.domain === "string" ? " domain=" + value.domain.replace(/[^a-z-]/g, "").slice(0, 40) : ""} reason=${String(error?.message ?? "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60)}`);
      }
      if (!before || !localWorkspace || !localSession?.resume || !sessionEnded(error) || ["login", "logout"].includes(operation)) throw error;
      // Another request may have renewed it meanwhile.
      if (programSessions.get(event.sender) === before) await renewStation(event);
      return handleLocalPrograms(event, operation, value);
    }
  });
  const handleLocalPrograms = async (event, operation, value) => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    const api = createLocalProgramApi(localEnv);
    if (localWorkspace && (!api || api.owner !== localEnv.HOUSEMIX_MUSIC_TENANT_ID?.toLowerCase())) throw new Error("local_workspace_station_mismatch");
    if (operation === "status") return api ? { owner: api.owner, primaryConnection: api.localWriterAllowed, badge: stationBadge } : null;
    if (!api) throw new Error("local_programs_disabled");
    if (operation === "telemetry") return api.telemetry(value);
    if (operation === "unwatch" || operation === "login" || operation === "logout") {
      programWatches.get(event.sender)?.();
      programWatches.delete(event.sender);
      if (operation === "unwatch") return;
    }
    if (["script-unwatch", "login", "logout"].includes(operation)) {
      scriptWatches.get(event.sender)?.();
      scriptWatches.delete(event.sender);
      if (operation === "script-unwatch") return;
    }
    if (["commercial-unwatch", "login", "logout"].includes(operation)) {
      commercialWatches.get(event.sender)?.();
      commercialWatches.delete(event.sender);
      if (operation === "commercial-unwatch") return;
    }
    if (operation === "logout") {
      studioFeeds.get(event.sender)?.stop();
      studioFeeds.delete(event.sender);
      programLoginAttempts.delete(event.sender);
      const previous = programSessions.get(event.sender);
      programSessions.delete(event.sender);
      if (previous) await api.logout(previous);
      return true;
    }
    if (operation === "login") {
      studioFeeds.get(event.sender)?.stop();
      studioFeeds.delete(event.sender);
      const attempt = Symbol("local-login");
      programLoginAttempts.set(event.sender, attempt);
      const previous = programSessions.get(event.sender);
      programSessions.delete(event.sender);
      if (previous) void api.logout(previous).catch(() => {});
      const result = value?.station === true ? await stationModuleSession(api) : await api.session(value);
      if (typeof result.token !== "string") throw new Error("invalid_local_session");
      if (localWorkspace) {
        try {
          const binding = await api.binding(result.token);
          if (binding.sourceOwner !== localEnv.HOUSEMIX_MUSIC_SOURCE_OWNER_ID?.toLowerCase() ||
              binding.slug !== safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG)) throw new Error("local_workspace_station_mismatch");
          if (typeof binding.name === "string" && binding.name.trim()) localStationName = binding.name;
        } catch (error) { await api.logout(result.token).catch(() => {}); throw error; }
      }
      if (event.sender.isDestroyed() || programLoginAttempts.get(event.sender) !== attempt) {
        void api.logout(result.token).catch(() => {});
        throw new Error("local_login_superseded");
      }
      programLoginAttempts.delete(event.sender);
      programSessions.set(event.sender, result.token);
      if (typeof result.badge === "string") stationBadge = result.badge;
      if(localWorkspace&&api.localWriterAllowed&&["primary_server","workstation"].includes(result.deviceRole)&&event.sender===mainWindow?.webContents){
        const sender=event.sender,token=result.token;
        const slug=safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG);
        const active=()=>!sender.isDestroyed()&&programSessions.get(sender)===token;
        // The station's online folders (radiofm and radiofm991) once known.
        const folders=async()=>stationXmlFolders();
        const writeStationXml=async(filename,xml)=>{
          for(const folder of await folders()){
            const target=xmlFilePath(folder,filename);
            await fs.promises.mkdir(path.dirname(target),{recursive:true});
            if(active())await writeXmlIfChanged(target,xml,{
              emit:activity=>{if(active())sender.send("housemix:local-activity",activity);},
            });
          }
        };
        const weatherIcons=xml=>localizeWeatherIcons(xml,async(name,bytes)=>{
          const target=path.join(accountAssetsRoot(slug),"imagens","diversas","tempo",name+".png");
          if(!fs.existsSync(target)){await fs.promises.mkdir(path.dirname(target),{recursive:true});await fs.promises.writeFile(target,bytes);}
          return pathToFileURL(target).href.replace(/&/g,"&amp;");
        });
        const publisher=startStudioFeeds({
          active,
          onError:(filename,error)=>{console.warn("Local studio feed",filename,error.message);watchEnded(event,error.message);},
          // Each computer writes its own files for its own vMix, all from the same database.
          fetchXml:kind=>api.studioXml(token,kind,result.deviceRole==="primary_server"),
          async exists(filename){
            for(const folder of await folders()){
              try{if(!(await fs.promises.lstat(xmlFilePath(folder,filename))).isFile())return false;}
              catch(error){if(error?.code==="ENOENT")return false;throw error;}
            }
            return true;
          },
          // The transparent PNG the renderer already writes for logos.xml when there is no sponsor.
          async blank(){
            const target=path.join(accountAssetsRoot(slug),"imagens","diversas","studio-local","transparente.png");
            try{
              const stat=await fs.promises.lstat(target);
              if(stat.isFile()&&stat.size>8)return target;
            }catch(error){if(error?.code!=="ENOENT")throw error;}
            if(!active())throw Error("local_session_closed");
            await writePng(target,Buffer.from(TRANSPARENT_PNG,"base64"),"image/png");
            return target;
          },
          async materialize(hash){
            const target=path.join(accountAssetsRoot(slug),"imagens","diversas","studio-local",hash+".png");
            try{
              const stat=await fs.promises.lstat(target);
              if(stat.isFile()&&stat.size>8)return target;
              throw Error("invalid_local_studio_artwork");
            }catch(error){if(error?.code!=="ENOENT")throw error;}
            const source=await stationMedia(token,hash);
            const image=/^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([A-Za-z0-9+/=]+)$/.exec(source);
            if(!active()||!image)throw Error("invalid_local_studio_artwork");
            await writePng(target,Buffer.from(image[2],"base64"),image[1]);
            return target;
          },
          icons:weatherIcons,
          // Photo of an artist or of a site: saved once in this computer, in the background. A failure is tried again in ten minutes.
          external(url){
            const target=path.join(accountAssetsRoot(slug),"imagens","diversas","studio-local","web-"+crypto.createHash("sha256").update(url).digest("hex")+".png");
            const known=webPhotos.get(target);
            if(known===true)return target;
            if(known&&known>Date.now())return null;
            if(fs.existsSync(target)){webPhotos.set(target,true);return target;}
            webPhotos.set(target,Date.now()+600_000);
            void webImages.image(url).then(async photo=>{
              if(!photo.ok||!active())return;
              await writePng(target,Buffer.from(photo.bytes),photo.mime);
              webPhotos.set(target,true);publisher.refresh();
            }).catch(error=>console.warn("Photo of the XML not saved",String(error?.message??"").slice(0,80)));
            return null;
          },
          persist:writeStationXml,
        });
        // tempo.xml: the city of Cidade Tempo, straight from the forecast service. Without internet the last one stays.
        const weather=startWeatherFile({
          active,
          async settings(){
            const page=await api.commercialList(token,"station-settings");
            return page?.rows?.find(row=>row.data?.weather_city)?.data;
          },
          persist:async xml=>writeStationXml("tempo.xml",await weatherIcons(xml)),
          publish:async xml=>{if(result.deviceRole==="primary_server"){await api.weatherSnapshot(slug,xml);publisher.refresh();}},
          onError:error=>{writeLocalServerLog(`weather not updated reason=${String(error?.message??"unknown").replace(/[^A-Za-z0-9_.-]/g,"").slice(0,60)}`);watchEnded(event,error?.message);},
        });
        const rewrite=()=>{publisher.refresh(true);weather.rewrite();};
        localXmlRefresh.add(rewrite);
        const cleanup=()=>{sender.removeListener("destroyed",cleanup);localXmlRefresh.delete(rewrite);publisher.stop();weather.stop();};
        studioFeeds.set(sender,{stop:cleanup,refresh:publisher.refresh,weather:weather.refresh});
        sender.once("destroyed",cleanup);
      }
      return true;
    }
    const token = programSessions.get(event.sender);
    if (!token) throw new Error("invalid_local_session");
    if (operation === "xml-targets") {
      // Without a value: the station name, so the renderer computes the online folders as online does.
      if (!localWorkspace) throw new Error("invalid_local_programs_operation");
      if (value === undefined) return { name: localStationName };
      const accepted = acceptXmlTargets(localStationName, value);
      if (!accepted) throw new Error("invalid_local_xml_targets");
      if (JSON.stringify(accepted) !== JSON.stringify(localXmlTargets)) {
        localXmlTargets = accepted;
        console.log("Local XML folders:", accepted.join(", "));
        for (const refresh of localXmlRefresh) { try { refresh(); } catch {} }
      }
      return accepted;
    }
    if (operation === "operator-session" || operation === "interactivity") {
      const result = await (operation === "operator-session" ? api.operatorSession(token) : api.interactivity(token, value));
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      return result;
    }
    if (operation === "operator-list" || operation === "operator-revoke") {
      const result = await (operation === "operator-list" ? api.listOperators(token, value) : api.revokeOperator(token, value));
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      return result;
    }
    if (operation === "list" || operation === "media") {
      const result = await (operation === "list" ? api.read(token) : stationMedia(token, value));
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      return result;
    }
    if (["commercial-report","blitz-history","interactivity-history","agenda-script","script-ticker","studio-xml","studio-scene","teleprompter"].includes(operation)) {
      const result=await (operation==="commercial-report"?api.commercialReport(token,value):
        operation==="blitz-history"?api.blitzHistory(token):operation==="agenda-script"?
        api.agendaScript(token,value):operation==="script-ticker"?api.scriptTicker(token,value):
        operation==="studio-xml"?api.studioXml(token,value):operation==="studio-scene"?api.studioScene(token,value):operation==="teleprompter"?
        api.teleprompter(token,value):api.interactivityHistory(token,value));
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      return result;
    }
    if (["presenter-swap", "vmix-view", "vmix-scores", "vmix-clicks", "vmix-keys", "news-text", "audience", "link-bio", "social"].includes(operation)) {
      const result = await (operation === "presenter-swap" ? api.presenterSwap(token, value) : operation === "vmix-view" ? api.vmixView(token, value) : operation === "audience" ? api.audience(token, value) : operation === "link-bio" ? api.linkBio(token, value) : operation === "social" ? api.social(token, value) : operation === "vmix-scores" ? api.vmixScores(token) : operation === "vmix-keys" ? api.vmixKeys(token, value) : operation === "vmix-clicks" ? api.vmixClicks(token, value) : api.newsText(token, value));
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      return result;
    }
    if (["commercial-list", "commercial-save", "commercial-upload"].includes(operation)) {
      const result = await (operation === "commercial-list" ? api.commercialList(token, value) :
        operation === "commercial-save" ? api.commercialSave(token, value) : api.commercialUpload(token, value));
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      if(operation==="commercial-save"&&["broadcast","studio-images","clients","agenda","presenters","poll-history","battle-history","quiz-history","station-profile"].includes(value?.domain))
        studioFeeds.get(event.sender)?.refresh();
      if(operation==="commercial-save"&&value?.domain==="station-settings")studioFeeds.get(event.sender)?.weather?.();
      return result;
    }
    if (operation === "commercial-watch") {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("secure_storage_unavailable");
      const sender = event.sender;
      if (commercialWatches.has(sender)) return;
      const replica = openLocalJournalReplica(path.join(app.getPath("userData"), "local-commercial", api.owner),
        safeStorage, { scope: api.owner, applyEvent: rows => rows });
      const publish = value => {
        if (!sender.isDestroyed() && programSessions.get(sender) === token) sender.send("housemix:local-commercial-update", value);
      };
      const stop = api.watch(token, replica, publish, reason => { publish(null); watchEnded(event, reason); }, "commercial");
      const cleanup = () => { sender.removeListener("destroyed", cleanup); stop(); };
      commercialWatches.set(sender, cleanup);
      sender.once("destroyed", cleanup);
      return;
    }
    if (operation === "script-publish") {
      const { xml, slug } = await api.scriptFmXml(token, value);
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      const station = safeAccountSlug(slug);
      if (!station || (localWorkspace && station !== safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG)) ||
          typeof xml !== "string" || Buffer.byteLength(xml) > 1024 * 1024) throw new Error("invalid_script_publication");
      const filename = "roteiro.xml";
      const folders = localWorkspace ? stationXmlFolders() : [station];
      if (!localWorkspace) await ensureAccountLocalAssetFolders(station);
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      for (const folder of folders) {
        const target = xmlFilePath(folder, filename);
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await writeXmlIfChanged(target, xml);
        if (await fs.promises.readFile(target, "utf8") !== xml) throw new Error("script_publication_superseded");
      }
      void weatherReplica?.publish(station, xml, filename).catch(() => {});
      return true;
    }
    if (["script-list", "script-full", "script-get", "script-save"].includes(operation)) {
      const result = await (operation === "script-list" ? api.scripts(token, value) : operation === "script-full" ? api.scriptsFull(token) :
        operation === "script-get" ? api.script(token, value) : api.saveScript(token, value));
      if (programSessions.get(event.sender) !== token) throw new Error("invalid_local_session");
      return result;
    }
    if (operation === "script-watch") {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("secure_storage_unavailable");
      const sender = event.sender;
      if (scriptWatches.has(sender)) return;
      const replica = openLocalJournalReplica(path.join(app.getPath("userData"), "local-scripts", api.owner),
        safeStorage, { scope: api.owner, applyEvent: rows => rows });
      const publish = value => {
        if (!sender.isDestroyed() && programSessions.get(sender) === token) sender.send("housemix:local-scripts-update", value);
      };
      const stop = api.watch(token, replica, publish, reason => { publish(null); watchEnded(event, reason); }, "scripts");
      const cleanup = () => {
        sender.removeListener("destroyed", cleanup);
        stop();
      };
      scriptWatches.set(sender, cleanup);
      sender.once("destroyed", cleanup);
      return;
    }
    if (operation === "write") return api.write(token, value);
    if (operation === "watch") {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("secure_storage_unavailable");
      const sender = event.sender;
      if (programWatches.has(sender)) return;
      const replica = openLocalJournalReplica(path.join(app.getPath("userData"), "local-programs", api.owner),
        safeStorage, {
          scope: api.owner,
          applyEvent: (rows, event) => [
            ...rows.filter(row => row.id !== event.program_id),
            { id: event.program_id, version: event.version, data: event.data },
          ],
        });
      const publish = value => { if (!sender.isDestroyed()) sender.send("housemix:local-programs-update", value); };
      const stop = api.watch(token, replica, publish, reason => { publish(null); watchEnded(event, reason); });
      const cleanup = () => {
        sender.removeListener("destroyed", cleanup);
        stop();
      };
      programWatches.set(sender, cleanup);
      sender.once("destroyed", cleanup);
      return;
    }
    throw new Error("invalid_local_programs_operation");
  };
  ipcMain.handle("housemix:local-music", async (event, operation, value) => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    const api = createLocalMusicApi(localEnv);
    const sourceOwner = (localEnv.HOUSEMIX_MUSIC_SOURCE_OWNER_ID || (isProgramsHomologation ? api?.owner : "") || "").toLowerCase();
    const slug = safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG);
    if (api && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(sourceOwner)) throw new Error("invalid_music_source_owner");
    if (operationalMusic && !slug) throw new Error("invalid_music_station_slug");
    if (operation === "status") return api ? {owner:api.owner,sourceOwner,operational:operationalMusic,slug} : null;
    if (!api) throw new Error("local_music_disabled");
    if (!isProgramsHomologation && !operationalMusic) throw new Error("local_music_operational_approval_required");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("secure_storage_unavailable");
    const sender = event.sender;
    const previous = musicRuntimes.get(sender);
    if (operation === "logout") {
      musicRuntimes.delete(sender);
      if (previous && !sender.isDestroyed()) {
        sender.send("housemix:local-music-update", null);
        sender.send("housemix:local-music-status", null);
      }
      await previous?.cleanup();
      return true;
    }
    if (operation === "login") {
      if (previous && value?.station !== true) throw new Error("local_music_login_already_active");
      // The window reloaded (crash, freeze): its old reader is closed and a new one takes over.
      if (previous) { musicRuntimes.delete(sender); await previous.cleanup().catch(() => {}); }
      if (musicRuntimes.has(sender)) throw new Error("local_music_login_already_active");
      const send = (channel, payload) => { if (!sender.isDestroyed()) sender.send(channel, payload); };
      const directory = path.join(app.getPath("userData"), "local-music");
      const sink = createLocalMusicXmlSink(directory, api.scope, operationalMusic
        ? (localWorkspace ? () => stationXmlFolders().map(folder => xmlFilePath(folder, "musica.xml")) : xmlFilePath(slug, "musica.xml"))
        : undefined, operationalMusic && localWorkspace ? createTrackArtwork({
          cacheImage: (url, hint) => { const folder = stationXmlFolders()[0]; return folder ? cacheImageFileUrl(url, hint, folder) : null; },
          onReady: () => { void sink.refresh().catch(() => {}); },
        }) : undefined, operationalMusic && localWorkspace ? async images => {
          const folder = stationXmlFolders()[0];
          const file = value => folder && value ? localMediaFilesXml(value, folder) : "";
          return { cover: await file(images.cover), artist: await file(images.artist) };
        } : undefined);
      const rewriteMusic = () => { void sink.refresh().then(result => { if (result) send("housemix:local-music-xml-status", {path:result.path,ok:true}); }, () => {}); };
      if (operationalMusic && localWorkspace) localXmlRefresh.add(rewriteMusic);
      const runtime = createLocalMusicRuntime({ api, directory,
        encryption: safeStorage, expectedBinding: operationalMusic ? {sourceOwner,slug} : null, onSnapshot: payload => {
          send("housemix:local-music-update", payload);
          if (localWorkspace) forwardLocalMusic(payload);
          if (sink && payload) void sink.publish(payload).then(result => send("housemix:local-music-xml-status", {path:result.path,ok:true}),
            () => send("housemix:local-music-xml-status", {path:sink.filename,ok:false}));
        },
        onStatus: payload => send("housemix:local-music-status", payload) });
      const cleanup = async () => {
        sender.removeListener("destroyed", destroyed);
        localXmlRefresh.delete(rewriteMusic);
        await runtime.close();
      };
      const destroyed = () => { musicRuntimes.delete(sender); void cleanup(); };
      const entry = { runtime, cleanup };
      musicRuntimes.set(sender, entry);
      sender.once("destroyed", destroyed);
      try {
        if (value?.station === true) {
          ensureLocalSession();
          try { return await runtime.login({ resume: localSession.resume }); }
          catch (error) { logStationModule("music", error); if (error.message === "invalid_local_session") clearLocalSession(); throw error; }
        }
        return await runtime.login(value);
      }
      catch (error) {
        if (musicRuntimes.get(sender) === entry) musicRuntimes.delete(sender);
        await cleanup();throw error;
      }
    }
    if (operation === "last" && localWorkspace) return lastLocalMusic;
    if (!previous) throw new Error("invalid_local_session");
    if (operation === "list") return previous.runtime.read();
    if (operation === "distribution-status") return previous.runtime.distributionStatus();
    if (operation === "enqueue") return previous.runtime.enqueue(value);
    if (operation === "catalog") return previous.runtime.catalog(value);
    if (operation === "save-blocked") return previous.runtime.saveBlocked(value);
    if (operation === "cleaning") return previous.runtime.cleaning(value);
    if (operation === "save-blocked-images") return previous.runtime.saveBlockedImages(value);
    if (operation === "show-curiosity") return previous.runtime.showCuriosity(value);
    if (operation === "import-curiosities") return previous.runtime.importCuriosities(value);
    if (operation === "save-curiosity") return previous.runtime.saveCuriosity(value);
    if (operation === "flush") return previous.runtime.flush();
    throw new Error("invalid_local_music_operation");
  });
  ipcMain.handle("housemix:native-consumption", event => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    return { ...nativeDownloads, ...nativeSupabaseImages, ...nativeVmixImages, ...weatherConsumption, ...weatherReplica?.status() };
  });
  ipcMain.handle("housemix:weather-replica", async (event, operation, stationId, slug, xml, filename = "tempo.xml") => {
    if (!isTrustedDesktopRenderer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted_renderer");
    const station = safeAccountSlug(slug);
    if (!weatherReplica || !station) return null;
    const { selected } = readStationRole(app.getPath("userData"), stationId);
    if (operation === "read" && (isLocutor || selected === "secondary")) {
      weatherConsumption.weatherReads++;
      const snapshot = await weatherReplica.read(station, filename);
      if (snapshot) weatherConsumption.weatherHits++;
      return snapshot;
    }
    if (operation === "publish" && !isLocutor && selected === "principal") {
      const queued = await weatherReplica.publish(station, xml, filename);
      if (queued) weatherConsumption.weatherEnqueued++;
      return queued;
    }
    return null;
  });
  const tickerFeed = webImages;
  const readArticle = createArticleReader({ BrowserWindow, session });
  ipcMain.handle("housemix:ticker-feed", (event, kind, value) => {
    if (event.senderFrame !== event.sender.mainFrame || !event.senderFrame.url.startsWith("housemix://desktop/")) {
      throw Error("ticker_feed_unavailable");
    }
    if (kind === "quotes") return tickerFeed.quotes();
    if (kind === "rss") return tickerFeed.rss(value);
    if (kind === "weather") return tickerFeed.weather(value);
    if (kind === "page") return tickerFeed.page(value);
    if (kind === "article") return readArticle(value);
    if (kind === "image") return tickerFeed.image(value);
    if (kind === "photos") return tickerFeed.photos(value);
    throw Error("invalid_ticker_feed");
  });
  // The site goes from this computer to the station's own server. Only the House Mix screen asks for it.
  ipcMain.handle("housemix:site-publish", (event, value) => {
    if (event.senderFrame !== event.sender.mainFrame || !event.senderFrame.url.startsWith("housemix://desktop/") || !localMediaReader || !value || typeof value !== "object") throw Error("site_publish_unavailable");
    return require("./site-publish.cjs").publishSite(value, sha => localMediaReader(sha));
  });
  ipcMain.handle("housemix:vmix-api", (_event, base, apiPath, username, password) => fetchVmixApi(base, apiPath, username, password));
  ipcMain.handle("housemix:vmix-batch", (event, base, paths, username, password) => {
    if (drainingVmix || installingDownloadedUpdate || isQuitting ||
        event.senderFrame !== event.sender.mainFrame ||
        !event.senderFrame.url.startsWith("housemix://desktop/")) throw Error("vmix_batch_unavailable");
    return vmixRunner.run(base, paths, username, password);
  });
  ipcMain.handle("housemix:xml-path", (_event, slug, filename) => xmlFilePath(
    localWorkspace && safeAccountSlug(slug) === safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG) ? stationXmlFolders()[0] : slug, filename));
  ipcMain.handle("housemix:xml-save", async (event, slug, filename, content) => {
    if (operationalMusic && String(filename).toLowerCase() === "musica.xml" &&
        (safeAccountSlug(slug) === safeAccountSlug(process.env.HOUSEMIX_MUSIC_STATION_SLUG) || isStationXmlFolder(slug))) throw new Error("local_music_xml_authority");
    if (typeof content !== "string" || content.length > 5_000_000 || !content.trim().startsWith("<")) {
      throw new Error("Invalid XML content");
    }
    await ensureAccountLocalAssetFolders(slug);
    // Local mode: the station's file goes to the folders the vMix reads online (radiofm and radiofm991).
    const local = localWorkspace && safeAccountSlug(slug) === safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG);
    const folders = local ? stationXmlFolders() : [slug];
    const xml = await pngOnlyXml(localWorkspace && localMediaReader ? await localMediaFilesXml(content, slug) : content, slug);
    let first;
    for (const folder of folders) {
      const target = xmlFilePath(folder, filename);
      if (local) await fs.promises.mkdir(path.dirname(target), { recursive: true });
      // Only changed XML bytes reach the disk and the local-write indicator.
      const result = await writeXmlIfChanged(target, xml, {
        emit(activity) {
          try {
            if (!event.sender.isDestroyed()) event.sender.send("housemix:local-activity", activity);
          } catch { /* status UI is never allowed to interrupt a save */ }
        },
      });
      first ??= result;
    }
    return first.path;
  });
  ipcMain.handle("housemix:xml-read", async (_event, slug, filename) => {
    // The script is read where it is written: in the local mode, the station's own folders, not the one of the internal name.
    const local = localWorkspace && filename === "roteiro.xml" && safeAccountSlug(slug) === safeAccountSlug(localEnv.HOUSEMIX_MUSIC_STATION_SLUG);
    for (const folder of local ? [...stationXmlFolders(), slug] : [slug]) {
      const target = xmlFilePath(folder, filename);
      try {
        const stat = await fs.promises.stat(target);
        if (stat.isFile() && stat.size <= 5_000_000) return await fs.promises.readFile(target, "utf8");
      } catch { /* the next folder */ }
    }
    return null;
  });
  ipcMain.handle("housemix:image-cache", (_event, sourceUrl, hint, slug, refresh) => cacheRemoteImage(sourceUrl, hint, slug, refresh === true));
  ipcMain.handle("housemix:image-cache-file-url", (_event, sourceUrl, hint, slug) => cacheImageFileUrl(sourceUrl, hint, slug));
  ipcMain.handle("housemix:image-cached-file-url", (_event, sourceUrl, hint, slug) => getCachedImageFileUrl(sourceUrl, hint, slug));
  ipcMain.handle("housemix:image-save-local", (_event, slug, bytes, contentType, hint) => saveLocalImage(slug, bytes, contentType, hint));
  ipcMain.handle("housemix:window-fullscreen", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || !auxiliaryWindows.has(win)) return false;
    win.setFullScreen(!win.isFullScreen());
    return win.isFullScreen();
  });
  ipcMain.handle("housemix:window-state", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return { auxiliary: !!win && auxiliaryWindows.has(win), fullscreen: !!win?.isFullScreen() };
  });
}

function desktopPreferencesPath() {
  return path.join(app.getPath("userData"), "desktop-preferences.json");
}

function readDesktopPreferences() {
  try {
    const parsed = JSON.parse(fs.readFileSync(desktopPreferencesPath(), "utf8"));
    return { startWithWindows: parsed.startWithWindows !== false };
  } catch {
    return { startWithWindows: true };
  }
}

function saveDesktopPreferences(preferences) {
  fs.mkdirSync(path.dirname(desktopPreferencesPath()), { recursive: true });
  fs.writeFileSync(desktopPreferencesPath(), JSON.stringify(preferences, null, 2), "utf8");
}

function applyStartWithWindows(enabled) {
  if (process.platform !== "win32") return false;
  app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath });
  return true;
}

function configureDesktopStartup() {
  if (process.platform !== "win32") return;
  applyStartWithWindows(readDesktopPreferences().startWithWindows);
}

// All scheduled times use the WINDOWS COMPUTER'S LOCAL TIMEZONE.
const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
// The page of the Cenário Interativo for the vMix of this computer, answered by a hidden window of the program.
let sceneServer = null, sceneWindow = null, sceneReady = null, sceneListener = () => {};
const sceneCalls = new Map();
function sceneRelayWindow() {
  if (sceneWindow && !sceneWindow.isDestroyed()) return sceneReady;
  const options = createWindowOptions(path.join(__dirname, "preload.cjs"));
  const win = sceneWindow = new BrowserWindow({ ...options, show: false, width: 400, height: 300, skipTaskbar: true });
  sceneReady = new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error("scene_relay_timeout")), 30_000);
    win.webContents.ipc.once("housemix:scene-ready", () => { clearTimeout(late); resolve(win); });
  });
  sceneReady.catch(() => { if (!win.isDestroyed()) win.destroy(); });
  win.webContents.ipc.on("housemix:scene-reply", (_event, id, ok, value) => { const call = sceneCalls.get(id); if (!call) return; sceneCalls.delete(id); clearTimeout(call.late); if (ok) call.resolve(value); else call.reject(new Error(String(value))); });
  win.webContents.ipc.on("housemix:scene-push", (_event, message) => sceneListener(message));
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("render-process-gone", () => { if (!win.isDestroyed()) win.destroy(); });
  win.on("closed", () => { if (sceneWindow === win) { sceneWindow = null; sceneReady = null; } for (const [id, call] of sceneCalls) { sceneCalls.delete(id); clearTimeout(call.late); call.reject(new Error("scene_relay_closed")); } });
  void win.loadURL("housemix://desktop/cenario-relay?app=local-workspace").catch(() => {});
  return sceneReady;
}
function startScenePage() {
  if (sceneServer || isLocutor || !localWorkspace) return;
  const { createSceneServer } = require("./scene-server.cjs");
  sceneServer = createSceneServer({ dist: path.join(app.getAppPath(), "dist"), log: writeLocalServerLog,
    relay: {
      onMessage: listener => { sceneListener = listener; },
      call: async (method, args) => {
        const win = await sceneRelayWindow(), id = crypto.randomUUID();
        return new Promise((resolve, reject) => {
          const late = setTimeout(() => { sceneCalls.delete(id); reject(new Error("scene_relay_timeout")); }, 30_000);
          sceneCalls.set(id, { resolve, reject, late });
          win.webContents.send("housemix:scene-request", { id, method, args });
        });
      },
    },
    media: {
      image: sha => localMediaReader(sha),
      local: async name => {
        const [slug, ...rest] = name.split("/"), png = await ensurePngFile(cachedImagePath(slug, rest.join("/")));
        return png ? { mime: "image/png", bytes: await fs.promises.readFile(png) } : null;
      },
    } });
}
function stopScenePage() { sceneServer?.stop(); sceneServer = null; if (sceneWindow && !sceneWindow.isDestroyed()) sceneWindow.destroy(); }
function isTrustedDesktopRenderer(event) {
  const url = event?.sender?.getURL?.() || "";
  return url === "housemix://desktop/" || url.startsWith("housemix://desktop/");
}
function getLocalMusicSources() {
  if (localMusicSources) return localMusicSources;
  localMusicSources = createLocalMusicSourceManager(app.getPath("userData"), (stationId) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("housemix:music-changed", stationId);
    }
  });
  return localMusicSources;
}
function isVmixControlWindow(win) {
  try {
    if (win.isDestroyed()) return false;
    const url = new URL(win.webContents.getURL());
    return url.protocol === "housemix:" && url.hostname === "desktop" &&
      (url.pathname === "/vmix-control" || url.pathname.startsWith("/vmix-control/"));
  } catch { return false; }
}
/** Downloads (when needed) and installs, on the updating screen. A failed download leaves the House Mix working. */
async function updateWithScreen() {
  let splash = null;
  try {
    splash = require("./splash.cjs");
    updateScreen = splash.createSplash({ BrowserWindow, kind: "updating", icon: path.join(__dirname, "assets", "house-mix.ico"),
      onRetry: () => { updateScreen?.close(); updateScreen = null; void updateWithScreen(); }, onClose: () => { updateScreen?.close(); updateScreen = null; }, onGone: () => { updateScreen = null; } });
    updateScreen.set(splash.downloadState(latestUpdateStatus.version, updateNotes));
  } catch { updateScreen = null; }
  const version = latestUpdateStatus.version, status = next => { latestUpdateStatus = next; if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("housemix:update-status", next); };
  const failed = (reason, code) => {
    updateScreen?.set({ d: "não terminou", k: reason, t: "O House Mix continua funcionando na versão atual. Código " + code, erro: true });
    return false;
  };
  if (!updateDownloaded) {
    status({ status: "downloading", version, percent: 0 });
    try { await desktopAutoUpdater.downloadUpdate(); } catch (error) {
      writeLocalServerLog("update download failed reason=" + String(error?.code ?? error?.message ?? "").replace(/[^A-Za-z0-9_ .-]/g, "").slice(0, 80));
      status({ status: "available", version, percent: 0 });
      return failed("o download parou. Confira a internet", "AT-01");
    }
    for (let n = 0; n < 50 && !updateDownloaded; n++) await new Promise(done => setTimeout(done, 100));
  }
  updateScreen?.set({ d: "fechando o House Mix / 100%", p: 100, k: "agora:", t: "guardando o que está aberto...", erro: false });
  const installed = await installDownloadedUpdate();
  return installed || failed("não foi possível começar a instalação", "AT-06");
}
async function installDownloadedUpdate() {
  if(activation?.isBusy())return false;
  if (!updateDownloaded || !desktopAutoUpdater || installingDownloadedUpdate) return false;
  installingDownloadedUpdate = true;
  await Promise.race([vmixRunner.drain(), new Promise(done => setTimeout(done, 8000))]);
  if (updateInstallTimer) clearTimeout(updateInstallTimer);
  if (updateCheckTimer) clearInterval(updateCheckTimer);
  // Do not persist passwords or login tokens. The existing Electron session and
  // per-user vmix_last_connected ID handle reconnection after the restart.
  try {
    const open = BrowserWindow.getAllWindows().some(isVmixControlWindow);
    saveVmixUpdateRestore(app.getPath("userData"), latestUpdateStatus.version, open);
  } catch {}
  try {
    if (localRuntime.active() && !isQuitting) {
      isQuitting = true;
      await localRuntime.quit().catch(() => {});
    }
    // The House Mix closes now: this screen follows the install until the new version opens.
    if (!isLocutor) require("./update-progress.cjs").startInstallScreen({ exe: app.getPath("exe"), version: latestUpdateStatus.version });
    // NSIS: silent install AND restart House Mix automatically afterwards.
    writeLocalServerLog("update installer started version=" + latestUpdateStatus.version);
    desktopAutoUpdater.quitAndInstall(true, true);
    return true;
  } catch {
    installingDownloadedUpdate = false;
    isQuitting = false;
    return false;
  }
}
// Recover only local application windows, without restarting the native host.
function superviseDesktopRenderer(win, initialUrl) {
  const wc = win.webContents;
  win.on("close", event => { if (!event.defaultPrevented) closeAtOnce(win, writeLocalServerLog); });
  let lastUrl = initialUrl;
  let retryTimer = null;
  let stableTimer = null;
  let hangTimer = null;
  let attempts = 0;
  const local = (url) => typeof url === "string" && url.startsWith("housemix://desktop/");
  const active = () => !win.houseMixClosing && !isQuitting && !installingDownloadedUpdate && !win.isDestroyed() && !wc.isDestroyed();
  const log = (reason) => {
    try {
      fs.appendFileSync(path.join(app.getPath("userData"), "renderer-recovery.log"),
        JSON.stringify({ at: new Date().toISOString(), version: app.getVersion(), reason, attempts }) + "\n");
    } catch {}
  };
  const recover = (reason) => {
    if (!active() || retryTimer || !local(lastUrl)) return;
    clearTimeout(stableTimer);
    // On air: after three quick tries it keeps trying once a minute instead of leaving a dead window.
    const wait = attempts >= 3 ? 60000 : 2000 * (attempts + 1);
    attempts = Math.min(attempts + 1, 4);
    log(reason);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!active()) return;
      void win.loadURL(lastUrl).catch(() => recover("reload-rejected"));
    }, wait);
  };
  wc.on("did-start-navigation", (_event, url, _inPlace, isMainFrame) => {
    if (isMainFrame && local(url)) lastUrl = url;
  });
  wc.on("did-fail-load", (_event, code, _description, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && local(url)) recover("load-failed:" + code);
  });
  wc.on("render-process-gone", (_event, details) => recover("renderer-gone:" + details.reason));
  win.on("unresponsive", () => {
    clearTimeout(hangTimer);
    hangTimer = setTimeout(() => {
      // A frozen page does not answer a reload: its process is ended and the window opens again.
      if (active() && local(lastUrl)) { log("unresponsive"); wc.forcefullyCrashRenderer(); }
    }, 30000);
  });
  win.on("responsive", () => clearTimeout(hangTimer));
  wc.on("did-finish-load", () => {
    clearTimeout(retryTimer);
    retryTimer = null;
    clearTimeout(stableTimer);
    stableTimer = setTimeout(() => { attempts = 0; }, 60000);
  });
  win.on("closed", () => {
    clearTimeout(retryTimer);
    clearTimeout(stableTimer);
    clearTimeout(hangTimer);
  });
}

// A restored vMix Control stays above the HMD. Maximized, it would hide the vMix itself: then it is a normal window.
function keepVmixControlAbove(win) { win.setAlwaysOnTop(!win.isMaximized(), "floating"); }
// Opens filling the screen where the HMD is.
function openVmixControlMaximized(win) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow !== win) {
    const { x, y } = require("electron").screen.getDisplayMatching(mainWindow.getBounds()).workArea;
    win.setPosition(x, y);
  }
  for (const change of ["maximize", "unmaximize"]) win.on(change, () => keepVmixControlAbove(win));
  win.maximize(); win.show(); keepVmixControlAbove(win); win.focus();
}

// The vMix Control window being opened, before its address is loaded (one window only).
let openingVmixControl = null;
function openRestoredVmixControl() {
  if (openingVmixControl && !openingVmixControl.isDestroyed()) return;
  if (BrowserWindow.getAllWindows().some(isVmixControlWindow)) return;
  const options = createWindowOptions(path.join(__dirname, "preload.cjs"));
  const win = new BrowserWindow({
    ...options, width: 1280, height: 800, minWidth: 800, minHeight: 550,
    backgroundColor: "#111111",
  });
  openingVmixControl = win;
  win.on("closed", () => { if (openingVmixControl === win) openingVmixControl = null; });
  auxiliaryWindows.add(win);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("housemix://desktop/")) return;
    event.preventDefault();
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
  });
  win.once("ready-to-show", () => openVmixControlMaximized(win));
  // Local mode: same VmixControl screen, fed by the station's database and the single local login.
  const entry = localWorkspace ? "housemix://desktop/vmix-control/automation?app=local-workspace" :
    "housemix://desktop/vmix-control/automation?resumeVmix=1";
  superviseDesktopRenderer(win, entry);
  void win.loadURL(entry).catch(() => {});
}


function configureAutoUpdater() {
  if (!app.isPackaged) return;

  try {
    ({ autoUpdater: desktopAutoUpdater } = require("electron-updater"));
    if (isLocutor) desktopAutoUpdater.channel = "locutor";
    // The download starts when the operator asks for the update, and is followed on its own screen.
    desktopAutoUpdater.autoDownload = isLocutor;
    // Install only when explicitly requested, not on normal exit.
    desktopAutoUpdater.autoInstallOnAppQuit = false;
    desktopAutoUpdater.autoRunAppAfterInstall = true;
    const publishStatus = (status) => {
      latestUpdateStatus = status;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("housemix:update-status", status);
    };
    // An update already offered stays on the screen while a new search runs, or fails without internet.
    desktopAutoUpdater.on("checking-for-update", () => { if (!["available", "downloading", "downloaded"].includes(latestUpdateStatus.status)) publishStatus({ status: "checking" }); });
    desktopAutoUpdater.on("update-available", (info) => {
      if (updateDownloaded || latestUpdateStatus.status === "downloading") return;
      updateNotes = info.releaseNotes ?? "";
      publishStatus({ status: "available", version: info.version, percent: 0 });
    });
    desktopAutoUpdater.on("download-progress", (progress) => {
      publishStatus({ ...latestUpdateStatus, status: "downloading", percent: Math.max(0, Math.min(100, Math.round(progress.percent || 0))) });
      try { updateScreen?.set(require("./splash.cjs").downloadState(latestUpdateStatus.version, updateNotes, progress)); } catch {}
    });
    desktopAutoUpdater.on("update-not-available", () => publishStatus({ status: "idle" }));
    desktopAutoUpdater.on("error", () => {
      if (!["available", "downloading", "downloaded"].includes(latestUpdateStatus.status)) publishStatus({ status: "idle" });
    });
    desktopAutoUpdater.on("update-downloaded", (info) => {
      updateDownloaded = true;
      publishStatus({ status: "downloaded", version: info.version, percent: 100 });
    });
  } catch {
    // Updates are optional; an updater issue must not block the local app.
    desktopAutoUpdater = null;
  }
}

async function checkForDesktopUpdate() {
  if (!app.isPackaged || !desktopAutoUpdater || updateCheckInFlight || updateDownloaded || askingUpdate || updateScreen || latestUpdateStatus.status === "downloading") return;
  if (require("./versions.cjs").paused(app.getPath("userData"))) return;

  updateCheckInFlight = true;
  try {
    await desktopAutoUpdater.checkForUpdates();
  } catch {
    // Offline startup and local data access must continue when updates fail.
  } finally {
    updateCheckInFlight = false;
  }
}

function scheduleDesktopUpdates() {
  if (!app.isPackaged || !desktopAutoUpdater || updateCheckTimer) return;
  void checkForDesktopUpdate();
  updateCheckTimer = setInterval(() => {
    void checkForDesktopUpdate();
  }, UPDATE_CHECK_INTERVAL_MS);
  updateCheckTimer.unref?.();
  app.on("browser-window-focus", () => void checkForDesktopUpdate());
  app.on("activate", () => void checkForDesktopUpdate());
}

async function registerRendererProtocol() {
  const rendererRoot = path.join(app.getAppPath(), "dist");
  protocol.handle("housemix", (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    const media = localWorkspace && localMediaReader ? localMediaHash(request.url) : null;
    if (media) return localMediaReader(media).then(
      image => new Response(image.bytes, { headers: { "Content-Type": image.mime, "Cache-Control": "private, max-age=86400" } }),
      () => new Response("Not found", { status: 404 }),
    );

    const filePath = resolveRendererRequestPath(
      request.url,
      rendererRoot,
      (candidate) => fs.existsSync(candidate)
    );

    if (!filePath) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(filePath).toString());
  });
  protocol.handle("housemix-local", async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname !== "asset") return new Response("Not found", { status: 404 });
      const [accountSlug, ...segments] = decodeURIComponent(parsed.pathname).replace(/^\//, "").split("/");
      const filePath = cachedImagePath(accountSlug, segments.join("/"));
      const png = await ensurePngFile(filePath);
      if (!png) return new Response("Not found", { status: 404 });
      return net.fetch(pathToFileURL(png).toString());
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

function registerDesktopOAuthProtocol() {
  if (process.defaultApp && process.argv[1]) {
    app.setAsDefaultProtocolClient("housemix", process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient("housemix");
  }
}

function createMainWindow() {
  const windowOptions = createWindowOptions(path.join(__dirname, "preload.cjs"));
  windowOptions.icon = path.join(__dirname, "assets", "house-mix.ico");
  mainWindow = new BrowserWindow(windowOptions);
  mainWindow.webContents.on("did-finish-load", () => {
    if (!pendingPlayerOAuthCallback) return;
    mainWindow.webContents.send("housemix:player-oauth-callback", pendingPlayerOAuthCallback);
    pendingPlayerOAuthCallback = null;
  });
  const showMain = () => {
    openingShow = null;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.maximize(); mainWindow.show(); mainWindow.focus();
    if (takeVmixUpdateRestore(app.getPath("userData"), app.getVersion())) {
      setTimeout(() => openRestoredVmixControl(), 700);
    }
  };
  if (opening && !opening.finished()) openingShow = showMain;
  mainWindow.once("ready-to-show", () => { if (openingShow) opening.windowReady(); else showMain(); });
  mainWindow.on("closed", () => { mainWindow = null; stopScenePage(); });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("housemix://desktop/")) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1280, height: 800, minWidth: 800, minHeight: 550,
          show: false, autoHideMenuBar: true, backgroundColor: "#0c1855",
          webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true }
        }
      };
    }
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("did-create-window", (child, details) => {
    auxiliaryWindows.add(child);
    superviseDesktopRenderer(child, details.url);
    child.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedExternalUrl(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    child.webContents.on("will-navigate", (event, targetUrl) => {
      if (targetUrl.startsWith("housemix://desktop/")) return;
      event.preventDefault();
      if (isAllowedExternalUrl(targetUrl)) void shell.openExternal(targetUrl);
    });
    child.once("ready-to-show", () => {
      if (isVmixControlWindow(child)) openVmixControlMaximized(child); else child.show();
    });
  });

  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (targetUrl.startsWith("housemix://desktop/")) return;
    event.preventDefault();
    if (isAllowedExternalUrl(targetUrl)) void shell.openExternal(targetUrl);
  });

  const entry = localWorkspace ? "housemix://desktop/?app=local-workspace" :
    isProgramsHomologation ? (process.env.HOUSEMIX_HOMOLOGATION_DOMAIN === "music" ? "housemix://desktop/?app=music-homologation" : "housemix://desktop/?app=programs-homologation")
    : isLocutor ? "housemix://desktop/?app=locutor" : "housemix://desktop/";
  superviseDesktopRenderer(mainWindow, entry);
  void mainWindow.loadURL(entry).catch(() => {});
}

function resolveLocalApiHostPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "runtime", "local-api-host", "HouseMix.OfflineFirst.Host.exe");
  }
  return path.join(__dirname, "runtime", "local-api-host", "HouseMix.OfflineFirst.Host.exe");
}

function localRuntimeRoot() {
  return path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "HouseMix", "OfflineFirst");
}
const localRuntimeRepair = () => createRuntimeRepair({ runtimeDir: path.dirname(path.dirname(resolveLocalApiHostPath())),
  root: localRuntimeRoot(), log: writeLocalServerLog });
// One supervised local server: starts in the background, says "Ligando o banco…" after 2 s, repairs
// itself at the first failure (or if still stuck after 160 s) (never deleting or recreating the database) and retries.
const localRuntime = createLocalRuntimeSupervisor({
  startHost: hooks => startLocalApiHost({ executablePath: resolveLocalApiHostPath(), env: process.env, spawnProcess: spawn, ...hooks }),
  repair: report => localRuntimeRepair().repair(report),
  log: writeLocalServerLog,
  publish: publishLocalServerStatus,
  random: () => crypto.randomInt(1000),
});
// Paused while the local database is moved: no automatic restart in between.
const stopLocalRuntime = () => localRuntime.stop();
const resumeLocalRuntime = () => localRuntime.resume();
const startLocalRuntime = () => localRuntime.start();

function publishLocalServerStatus(status, detail) {
  if (detail?.phase === "failed") localServerProblem = { code: detail.code, message: detail.message, cause: detail.cause, at: detail.at };
  else if (detail?.phase === "ready" || detail?.phase === "inactive") localServerProblem = null;
  opening?.server(detail);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("housemix:local-server-status", status);
  mainWindow.webContents.send("housemix:local-server-detail", detail);
  mainWindow.webContents.send("housemix:local-server-problem", localServerProblem);
}

// "Enviar diagnóstico": a text file the operator can hand to support. Nothing leaves the computer by
// itself; secrets were removed when each line was logged and are removed again here.
async function saveLocalServerDiagnostic() {
  const { sanitizeLogLine } = require("./local-api-host.cjs");
  let found = null;
  try {
    const d = await localRuntimeRepair().diagnose();
    found = { oldServerProcesses: d.stale.length, portOwner: d.portOwner && { name: d.portOwner.name, houseMix: d.portOwner.ours }, postgres: d.postgres };
  } catch {}
  try { localServerLog ??= createLocalServerLog(path.join(localRuntimeRoot(), "logs")); } catch {}
  const report = ["House Mix — diagnóstico do servidor local", `Versão: ${app.getVersion()}`, `Gerado em: ${new Date().toISOString()}`,
    `Windows: ${require("node:os").release()}`, `Situação: ${JSON.stringify(localRuntime.detail())}`, `Verificação: ${JSON.stringify(found)}`,
    "", "Registro recente:", ...(localServerLog?.tail(300) ?? [])].map(sanitizeLogLine).join("\r\n");
  const file = path.join(app.getPath("documents"), `HouseMix-diagnostico-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`);
  fs.writeFileSync(file, report, "utf8");
  shell.showItemInFolder(file);
  return { saved: true, file };
}

// Scheduled change to the offline mode: at the chosen time the operator is asked to confirm it on the
// screen (password and the usual confirmation). Nothing switches by itself.
let planAReminder = null, planASnoozedUntil = 0;
function watchPlanASchedule() {
  clearInterval(planAReminder);
  // The final switch is not released in this version: no reminder, even for an older schedule file.
  if (!finalSwitchReleased()) return;
  planAReminder = setInterval(async () => {
    try {
      const file = path.join(localRuntimeRoot(), "plan-a-schedule.json");
      if (!fs.existsSync(file) || !mainWindow || mainWindow.isDestroyed() || activation?.isBusy()) return;
      const { at } = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!Number.isFinite(at) || Date.now() < at || Date.now() < planASnoozedUntil) return;
      planASnoozedUntil = Date.now() + 3600_000;
      const choice = await dialog.showMessageBox(mainWindow, { type: "question", title: "House Mix Desktop",
        message: "Está na hora da mudança agendada", detail: "Confirme com a senha local para passar a usar o House Mix sem internet.",
        buttons: ["Abrir agora", "Lembrar em 1 hora"], defaultId: 0, cancelId: 1 });
      if (choice.response === 0 && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        mainWindow.webContents.send("housemix:plan-a-due");
      }
    } catch {}
  }, 30_000);
  planAReminder.unref?.();
}

function startWeatherReplica() {
  try {
    const config = weatherReplicaConfig(process.env);
    if (config && safeStorage.isEncryptionAvailable()) {
      weatherReplica = createWeatherReplica({
        config,
        directory: path.join(app.getPath("userData"), "offline-first"),
        encryption: safeStorage,
        transport: (url, options) => net.fetch(url, options),
      });
    }
  } catch {
    console.warn("House Mix local weather replication unavailable");
  }
}

// The preview of the vMix Control goes straight to the other computers of the station (vmix-view.mjs).
app.commandLine.appendSwitch("disable-features", "WebRtcHideLocalIpsWithMdns");
app.whenReady().then(async () => {
  try {
    startOpening();
    if (app.isPackaged && (!isProgramsHomologation || localWorkspace) && !isLocutor && process.platform === "win32" && safeStorage.isEncryptionAvailable()) {
      workstationPairing = createWorkstationPairing({ filename: path.join(app.getPath("userData"), "workstation-pairing.enc"), encryption: safeStorage });
      const profile = await workstationPairing.load();
      if (profile?.status === "paired") {
        pairedWorkstation = profile; localWorkspace = true;
        const remembered = readLocalSession();
        if (remembered) { localSession = remembered; if (remembered.once) writeLocalSession(remembered, false, true); }
      }
      // The station's database starts first, in the background: no question or window waits for it.
      if (!isProgramsHomologation && !pairedWorkstation) void startLocalRuntime();
      if(!isProgramsHomologation&&!pairedWorkstation){
        activation=createActivation({app,dialog,safeStorage,runtime:path.join(process.resourcesPath,"runtime"),
          root:path.join(process.env.LOCALAPPDATA,"HouseMix","OfflineFirst"),
          ready:()=>localRuntime.status()==="ready",start:resumeLocalRuntime,stop:stopLocalRuntime,paired:()=>!!pairedWorkstation,
          log:writeLocalServerLog,onLocalSession:session=>{localSession=session;writeLocalSession(session,false);}});
        const saved=activation.load();
        const remembered=saved?readLocalSession():null;
        // This computer has the station's local database: it opens on the normal login screen, which uses the
        // local password; a remembered session ("Mantenha-me conectado") opens already signed in.
        // Images that came with the copy but were left without a link are linked once, in the background.
        if(saved)void activation.relinkMedia().catch(error=>writeLocalServerLog(`station images not linked reason=${String(error?.message??"unknown").replace(/[^A-Za-z0-9_.-]/g,"").slice(0,60)}`));
        if(saved){primarySession=saved;localWorkspace=true;
          if(remembered){localSession=remembered;if(remembered.once)writeLocalSession(remembered,false,true);}}
      }
    }
    if (isProgramsHomologation) {
      session.defaultSession.webRequest.onBeforeRequest(
        (request, respond) => respond({ cancel: /^(?:https?|wss?):/i.test(request.url) }),
      );
      configureDesktopIpc();
      await registerRendererProtocol();
      createMainWindow();
      return;
    }
    if (localWorkspace) {
      // Candidate workspace deliberately does not mount cloud AuthProvider or
      // start remote image/weather/update jobs. Native local API still starts.
      if (app.isPackaged) configureDesktopStartup();
      // Only the NDI helper of this computer and the public album art search; never the paused cloud.
      session.defaultSession.webRequest.onBeforeRequest(
        (request, respond) => respond({ cancel: !localModeRequestAllowed(request.url, request.resourceType) }),
      );
      configureDesktopIpc();
      await registerRendererProtocol();
      if (!pairedWorkstation) void startLocalRuntime();
      if (!isLocutor) ndiBridge = startNdiBridge({ executablePath: path.join(app.isPackaged ? process.resourcesPath : __dirname, "runtime", "ndi-bridge", "NexoHubBridge.exe") });
      openingWaits?.({ runtime: Boolean(primarySession), secondary: Boolean(pairedWorkstation), music: Boolean(localSession) });
      if (pairedWorkstation && opening) void findPrincipal();
      createMainWindow();
      startScenePage();
      // The station updates from the public releases (GitHub) in local mode too; nothing goes to the cloud.
      if (!isLocutor) { configureAutoUpdater(); scheduleDesktopUpdates(); }
      return;
    }
    configureAutoUpdater();
    configureDesktopIpc();
    configureDesktopStartup();
    if (!isLocutor) registerDesktopOAuthProtocol();
    await registerRendererProtocol();
    await initializeLocalAssetFolders();
    if (!isLocutor) void startLocalRuntime();
    startWeatherReplica();
    if (!isLocutor) ndiBridge = startNdiBridge({ executablePath: path.join(app.isPackaged ? process.resourcesPath : __dirname, "runtime", "ndi-bridge", "NexoHubBridge.exe") });
    openingWaits?.({});
    createMainWindow();
    if (activation) watchPlanASchedule();
    const startupOAuthCallback = process.argv.find((arg) => arg.startsWith("housemix://desktop/oauth-callback"));
    if (startupOAuthCallback) forwardPlayerOAuthCallback(startupOAuthCallback);
    scheduleDesktopUpdates();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().filter(win => win !== imageDecoder && win !== sceneWindow).length === 0) createMainWindow();
    });
  } catch {
    dialog.showErrorBox(
      "House Mix Desktop",
      "Não foi possível iniciar o House Mix Desktop. Verifique a instalação e a configuração do ambiente local."
    );
    app.quit();
  }
});

app.on("before-quit", (event) => {
  if(activation?.isBusy()){event.preventDefault();return;}
  if (vmixRunner.busy() && !vmixGone) {
    event.preventDefault();
    if (!drainingVmix) {
      drainingVmix = true;
      // A vMix that does not answer never holds the House Mix open.
      void Promise.race([vmixRunner.drain(), new Promise(done => setTimeout(done, 8000))]).then(() => { vmixGone = true; app.quit(); });
    }
    return;
  }
  weatherReplica?.stop();
  try { videoStudio?.stop(); } catch (error) { console.warn("Video editor:", error.message); }
  stopScenePage();
  clearInterval(planAReminder);
  ndiBridge?.stop();
  localMusicSources?.close();
  localRoteiroSources?.close();
  if (updateInstallTimer) clearTimeout(updateInstallTimer);
  if (updateCheckTimer) clearInterval(updateCheckTimer);
  if (isQuitting || !localRuntime.active()) return;
  event.preventDefault();
  isQuitting = true;
  // Without a window there is nothing to wait for on the screen: whatever happens, the program ends.
  setTimeout(() => { writeLocalServerLog("program ended after waiting for the local server"); app.exit(0); }, 40_000).unref();
  void localRuntime.quit().finally(() => app.quit());
});

// When this process itself stops answering, nothing closes or saves: the log keeps how long, to find the cause.
{ let last = Date.now(); setInterval(() => { const late = Date.now() - last - 1000; last = Date.now(); if (late > 1500 && late < 600_000) writeLocalServerLog(`program busy for ${late} ms`); }, 1000).unref(); }
app.on("will-quit", () => { if (openAgain && !installingDownloadedUpdate) { app.relaunch(); } });
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
