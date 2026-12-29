import { resolveHmoEntry } from "./lib/hmoEntry";
import { createRoot } from "react-dom/client";

import "./styles/fonts.css";
import "./index.css";
import "./styles/player-tv.css";
import {
  LAYOUT_VERSION,
  LAYOUT_VERSION_KEY,
  purgeStaleLayoutKeys,
} from "@/lib/layoutVersion";

const isColorPreview = window.location.pathname === "/nexo-color-preview" && window.parent !== window;
if (!isColorPreview) {
// Layout cache-bust: single source of truth is src/lib/layoutVersion.ts.
// On version bump, purge stale layout caches once and reload one time.
try {
  const stored = localStorage.getItem(LAYOUT_VERSION_KEY);
  if (stored !== LAYOUT_VERSION) {
    purgeStaleLayoutKeys();
    localStorage.setItem(LAYOUT_VERSION_KEY, LAYOUT_VERSION);
    const RELOAD_FLAG = "__layout_version_reloaded_" + LAYOUT_VERSION;
    // A tela crítica do switcher nunca deve recarregar sozinha.
    // As demais páginas mantêm a recuperação de cache já existente.
    if (
      stored &&
      window.location.pathname !== "/vmix-control/switcher" &&
      !sessionStorage.getItem(RELOAD_FLAG)
    ) {
      sessionStorage.setItem(RELOAD_FLAG, "1");
      window.location.reload();
    }
  }
} catch {}

}
// Chunk-error recovery.
//
// When a dynamically imported chunk fails (typically because a new deploy has
// replaced the hashed asset while the tab was idle), we used to blindly call
// `window.location.reload()`. That is destructive for this app: the Dashboard
// loads its inner panels via internal state, not via routes, so a reload
// sends the user back to the current URL ("/" = Home) and loses the click
// that was in flight. Users report "clicked a page, it reloaded Home".
//
// Instead we:
//   1. let the lazy-retry wrapper in App.tsx retry the import in-place (fast
//      path, no reload, keeps user on the intended panel);
//   2. only fall back to a hard reload after several failures in a short
//      window, and only when the tab is *not* currently visible/interacting,
//      to avoid interrupting a click.
import { recoverFromChunkFailure } from "@/lib/lazyRetry";

const shouldReloadForChunkError = (errorText: string, source?: string) => {
  const fromBuiltAsset = (source || "").includes("/assets/");
  return (
    errorText.includes("Failed to fetch dynamically imported module") ||
    errorText.includes("Importing a module script failed") ||
    errorText.includes("Loading chunk") ||
    errorText.includes("ChunkLoadError") ||
    errorText.includes("error loading dynamically imported module") ||
    errorText.includes("Failed to load module script") ||
    (fromBuiltAsset && errorText.includes("Cannot read properties of undefined (reading 'default')"))
  );
};

window.addEventListener("vite:preloadError", () => {
  // Vite resolves the import as undefined when this event is cancelled.
  // Keep the rejection intact so lazyRetry can retry and report the real error.
  if (window.location.pathname !== "/vmix-control/switcher") {
    recoverFromChunkFailure();
  }
});

window.addEventListener("error", (event) => {
  const message = String(event.message || "");
  const source = String(event.filename || "");
  if (shouldReloadForChunkError(message, source)) {
    event.preventDefault();
    if (window.location.pathname !== "/vmix-control/switcher") {
      recoverFromChunkFailure();
    }
  }
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = String((event.reason as Error | string | undefined) ?? "");
  if (shouldReloadForChunkError(reason)) {
    event.preventDefault();
    if (window.location.pathname !== "/vmix-control/switcher") {
      recoverFromChunkFailure();
    }
  }
});


const root = createRoot(document.getElementById("root")!);
// Desktop main window only (the vMix control window keeps its own indicators):
// decorative loops rest while vMix has the focus, so the shared GPU stays free.
if ((window as { houseMixDesktop?: unknown }).houseMixDesktop && !(window as { __houseMixScene?: boolean }).__houseMixScene && !window.location.pathname.startsWith("/vmix-control")) {
  void import("./lib/unfocusedAnimationPause").then(({ installUnfocusedAnimationPause }) => installUnfocusedAnimationPause()).catch(() => {});
}
const isProgramsHomologation = window.location.protocol === "housemix:" &&
  new URLSearchParams(window.location.search).get("app") === "programs-homologation";
const isMusicHomologation = window.location.protocol === "housemix:" &&
  new URLSearchParams(window.location.search).get("app") === "music-homologation";
// The scene page opened in the vMix: this computer's own address, with the same bridge (desktop/scene-server.cjs).
const isScenePage = (window as { __houseMixScene?: boolean }).__houseMixScene === true;
const isLocalWorkspace = isScenePage || (window.location.protocol === "housemix:" &&
  new URLSearchParams(window.location.search).get("app") === "local-workspace");
const isAuthorityAdmin = window.location.protocol==="https:" && window.location.pathname==="/housemix-contingencia" && String(import.meta.env.VITE_HOUSEMIX_AUTHORITY_ADMIN_ENABLED)==="true";
const localHmoEntry = resolveHmoEntry(window.location, String(import.meta.env.VITE_HOUSEMIX_LOCAL_HMO_ENABLED)==="true");
const listenerPath=/^\/housemix-votar\/([a-z0-9][a-z0-9-]{1,62})$/.exec(window.location.pathname);
if(listenerPath && window.location.protocol==="https:"){
  void import("./components/LocalVoteEntry").then(({default:Entry})=>root.render(<Entry slug={listenerPath[1]}/>))
    .catch(()=>root.render(<p>Votação local indisponível.</p>));
}else if(localHmoEntry){
  void import("./components/LocalHmoCommercial").then(({default:Panel})=>root.render(<Panel initialTab={localHmoEntry.tab} onlineHref={localHmoEntry.onlineHref} scene={localHmoEntry.scene} tpView={localHmoEntry.tpView}/>))
    .catch(()=>root.render(<p>Operação comercial local indisponível.</p>));
}
else if((window.location.pathname.startsWith("/cenario-estudio-web/")||window.location.pathname==="/tp-externo")&&new URLSearchParams(window.location.search).get("hmo")==="local"){
  root.render(<p role="alert">Operação local indisponível.</p>);
}
else if(isAuthorityAdmin){
  void import("./components/AuthorityAdminPanel").then(({default:Panel})=>root.render(<main className="max-w-4xl mx-auto p-6 space-y-4"><h1 className="text-xl font-semibold">Nexo • Reserva por emissora</h1><Panel/></main>))
    .catch(()=>root.render(<p>Não foi possível abrir a administração do modo reserva.</p>));
}
else if (isLocalWorkspace && window.location.pathname.startsWith("/vmix-control")) {
  void Promise.all([import("./components/LocalVmixControlWindow"),import("react-router-dom")])
    .then(([{default:Window},{MemoryRouter}])=>root.render(<MemoryRouter><Window/></MemoryRouter>))
    .catch(()=>root.render(<p>Não foi possível abrir o vMix Control.</p>));
}
else if (isLocalWorkspace && !isScenePage && window.location.pathname === "/locutor") {
  void Promise.all([import("./components/LocalLocutorWindow"),import("react-router-dom"),import("@tanstack/react-query")])
    .then(([{default:Window},{MemoryRouter},{QueryClient,QueryClientProvider}])=>root.render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Window/></MemoryRouter></QueryClientProvider>))
    .catch(()=>root.render(<p>Não foi possível abrir o Locutor.</p>));
}
else if (isLocalWorkspace && !isScenePage && window.location.pathname === "/cenario-relay") {
  const desktop = window.houseMixDesktop as unknown as { sceneRelay: Parameters<typeof import("./lib/sceneRelay").startSceneRelay>[0] };
  void import("./lib/sceneRelay").then(({ startSceneRelay }) => startSceneRelay(desktop.sceneRelay, desktop as never));
}
else if (isLocalWorkspace && /^\/cenario(?:-horizontal|-tela(?:-full)?)?\/?$/.test(window.location.pathname)) {
  void Promise.all([import("./components/LocalScenarioWindow"),import("react-router-dom")])
    .then(([{default:Screen},{MemoryRouter}])=>root.render(<MemoryRouter initialEntries={[window.location.pathname+window.location.search]}><Screen full={/-(?:full|horizontal)\/?$/.test(window.location.pathname)}/></MemoryRouter>))
    .catch(()=>root.render(<p>Não foi possível abrir a tela do cenário.</p>));
}
else if (isLocalWorkspace) {
  void Promise.all([import("./components/LocalHouseMixWorkspace"),import("react-router-dom")])
    .then(([{default:Workspace},{MemoryRouter}])=>root.render(<MemoryRouter><Workspace/></MemoryRouter>))
    .catch(()=>root.render(<p>Não foi possível abrir o espaço local do House Mix.</p>));
}
else if (isMusicHomologation) {
  void import("./components/LocalMusicHomologation").then(({default:Music})=>root.render(<Music/>))
    .catch(()=>root.render(<p>Não foi possível abrir a homologação de Música.</p>));
}
else if (isProgramsHomologation) {
  void import("./components/ProgramaForm").then(({ default: ProgramaForm }) => root.render(
    <main className="mx-auto max-w-screen-xl p-6"><ProgramaForm /></main>,
  )).catch(() => root.render(<p>Não foi possível abrir o formulário de homologação.</p>));
}
else if(isColorPreview){void import("./pages/player/PlayerPreviewPage").then(({default:Preview})=>root.render(<Preview/>)).catch(error=>{console.error(error);root.render(<p>Prévia indisponível</p>);});}
else {void import("./App.tsx").then(({default:App})=>root.render(<App/>)).catch(error=>{console.error(error);recoverFromChunkFailure();root.render(<p>Não foi possível abrir o House Mix.</p>);});}

