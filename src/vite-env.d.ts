/// <reference types="vite/client" />

interface FileSystemFileHandle {
  getFile(): Promise<File>;
  kind: 'file';
  name: string;
}

interface HouseMixDesktopUpdateStatus {
  status: "idle" | "checking" | "available" | "downloading" | "downloaded";
  version?: string;
  percent?: number;
  installAt?: string;
}

type HouseMixLocalServerStatus = "inactive" | "starting" | "ready" | "retrying";
type HouseMixLocalServerProblem = { code: string; message: string; cause: string; at: number };
type HouseMixLocalServerDetail = {
  phase: "inactive" | "starting" | "slow" | "recovering" | "repairing" | "ready" | "retrying" | "failed" | "stopped";
  message: string | null;
  cause?: string;
  code: string | null;
  stages: Record<string, number> | null;
  actions: string[];
  at: number;
};

interface Window {
  showOpenFilePicker?: (options?: any) => Promise<FileSystemFileHandle[]>;
  houseMixDesktop?: {
    isDesktop: true;
    canProvisionLocalServer?: () => Promise<boolean>;
    provisionLocalServer?: (station: string) => Promise<boolean>;
    canPairWorkstation?: (recovery?: boolean) => Promise<boolean>;
    pairWorkstation?: (code: string) => Promise<boolean>;
    teamAccess?: (value: { op: "me" | "list" | "network" | "password" | "modules" | "approve" | "remove" | "refuse" | "online" | "computers" | "people" | "person"; profile?: string; password?: string; current?: string; do?: string; name?: string; color?: string; photo?: string | null; place?: string; asks?: boolean; modules?: string[]; id?: string; open?: boolean }) => Promise<unknown>;
    firstAccess?: (op: "available" | "enter" | "about" | "prepare" | "progress" | "person" | "finish", value?: Record<string, unknown>) => Promise<unknown>;
    stationLink?: (operation: "list" | "create" | "unlink" | { revoke: string }) => Promise<unknown>;
    getLocalServerStatus?: () => Promise<HouseMixLocalServerStatus>;
    onLocalServerStatus?: (callback: (status: HouseMixLocalServerStatus) => void) => () => void;
    getLocalServerProblem?: () => Promise<HouseMixLocalServerProblem | null>;
    getLocalServerDetail?: () => Promise<HouseMixLocalServerDetail>;
    onLocalServerDetail?: (callback: (detail: HouseMixLocalServerDetail) => void) => () => void;
    repairLocalServer?: () => Promise<HouseMixLocalServerDetail>;
    saveLocalServerDiagnostic?: () => Promise<{ saved: boolean; file: string }>;
    restartDesktop?: () => Promise<boolean>;
    onPlanADue?: (callback: () => void) => () => void;
    onLocalServerProblem?: (callback: (problem: HouseMixLocalServerProblem | null) => void) => () => void;
    localMusic?: (operation: "status" | "login" | "logout" | "list" | "enqueue" | "flush" | "catalog" | "save-curiosity" | "save-blocked" | "save-blocked-images" | "cleaning" | "show-curiosity" | "import-curiosities" | "distribution-status" | "last", value?: unknown) => Promise<unknown>;
    onLocalMusic?: (callback: (snapshot: unknown) => void) => () => void;
    onLocalMusicXmlStatus?: (callback: (status: {path:string;ok:boolean}) => void) => () => void;
    onLocalMusicStatus?: (callback: (status: unknown) => void) => () => void;
    localPrograms?: (operation: "presenter-swap" | "vmix-view" | "status" | "link-bio" | "social" | "login" | "logout" | "list" | "write" | "watch" | "unwatch" | "media" | "database-status" | "operator-list" | "operator-revoke" | "operator-session" | "interactivity" | "interactivity-history" | "script-list" | "script-full" | "script-get" | "script-save" | "script-watch" | "script-unwatch" | "script-publish" | "commercial-list" | "commercial-save" | "commercial-upload" | "commercial-watch" | "commercial-unwatch" | "commercial-report" | "blitz-history" | "vmix-clicks" | "vmix-scores" | "vmix-keys" | "audience" | "news-text" | "agenda-script" | "script-ticker" | "studio-xml" | "studio-scene" | "teleprompter" | "telemetry" | "xml-targets", value?: unknown) => Promise<unknown>;
    onLocalPrograms?: (callback: (snapshot: unknown) => void) => () => void;
    onLocalCommercial?: (callback: (snapshot: { cursor: string } | null) => void) => () => void;
    onLocalScripts?: (callback: (snapshot: { cursor: string } | null) => void) => () => void;
    generateLocalText?: (system: string, prompt: string) => Promise<string>;
    transcribeLocalAudio?: (streamUrl: string) => Promise<string>;
    listLocalTranscriptions?: (stationId: string) => Promise<Array<{id:string; texto_transcrito:string; timestamp_inicio:string; timestamp_fim:string|null}>>;
    appendLocalTranscription?: (stationId: string, text: string, start: string, end: string) =>
      Promise<{id:string; texto_transcrito:string; timestamp_inicio:string; timestamp_fim:string|null}>;
    onLocalActivity?: (callback: (event: {
      id: string | number;
      phase: "start" | "end";
      operation: "read" | "write";
      ok?: boolean;
    }) => void) => () => void;
    fetchVmixApi?: (base: string, path: string, username?: string, password?: string) => Promise<string>;
    sitePublish?: (value: Record<string, unknown>) => Promise<unknown>;
    tickerFeed?: {
      (kind: "quotes"): Promise<{ ok: boolean; stale?: boolean; error?: string; usd?: { bid: number; pctChange: number } | null; eur?: { bid: number; pctChange: number } | null }>;
      (kind: "page", url: string): Promise<{ ok: boolean; error?: string; content?: string }>;
      (kind: "rss", url: string): Promise<{ ok: boolean; stale?: boolean; error?: string; titles?: string[] }>;
      (kind: "weather", location: { lat: number; lon: number }): Promise<{ ok: boolean; stale?: boolean; error?: string; current?: { temperature_2m: number; weather_code: number }; daily?: { temperature_2m_min: number[]; temperature_2m_max: number[]; weather_code: number[] } | null }>;
    };
    videoEditor?: (operation: string, value?: unknown) => Promise<unknown>;
    onVideoEditor?: (callback: (value: unknown) => void) => () => void;
    runVmixBatch?: (base: string, paths: string[], username?: string, password?: string) => Promise<boolean[]>;
    serverSchedulesVmix?: boolean;
    platform: string;
    version: string;
    openExternal: (url: string) => Promise<boolean>;
    onPlayerOAuthCallback: (callback: (url: string) => void) => () => void;
    getAppVersion: () => Promise<string>;
    getDeviceIdentity?: () => Promise<{ deviceId: string; deviceName: string }>;
    stationActivation?: (action:string,args:{owner?:string;email?:string;token?:string;password?:string;package?:boolean;key?:string}) => Promise<unknown>;
    localAccount?: (operation:"status"|"sign-in"|"sign-out"|"package-choose"|"reset-password",args?:{email?:string;password?:string;remember?:boolean;key?:string}) => Promise<{available?:boolean;secondary?:boolean;team?:string|null;keyCheck?:boolean;signedIn?:boolean;email?:string|null;local?:boolean;ok?:boolean;relaunching?:boolean;chosen?:boolean;identity?:{station?:string;email?:string}}>;
    onLocalAccountChanged?: (callback:(status:{signedIn:boolean})=>void) => () => void;
    openLocalVmixControl?: () => Promise<boolean>;
    vmixClaim?: (key:string, release?:boolean) => Promise<boolean>;
    vmixExecutorReady?: (ready:boolean) => Promise<boolean>;
    getLanRole?: (stationId: string) => Promise<{selected:"principal"|"secondary"; effective:"cloud"|"lan"; lanActive:boolean; transport:string; message:string}>;
    setLanRole?: (stationId:string, role:"principal"|"secondary") => Promise<{selected:"principal"|"secondary"; effective:"cloud"|"lan"; lanActive:boolean; transport:string; message:string}>;
    onLanRoleChanged?: (callback:(status:{stationId:string;selected:"principal"|"secondary";effective:"cloud"|"lan";lanActive:boolean;transport:string;message:string})=>void)=>()=>void;
    getStartWithWindows: () => Promise<{ enabled: boolean; supported: boolean }>;
    setStartWithWindows: (enabled: boolean) => Promise<{ enabled: boolean; supported: boolean }>;
    getUpdateStatus: () => Promise<HouseMixDesktopUpdateStatus>;
    onUpdateStatus: (callback: (status: HouseMixDesktopUpdateStatus) => void) => () => void;
    downloadUpdate: () => Promise<boolean>;
    installUpdate: () => Promise<boolean>;
    versions?: (value: { op: "list" | "save" | "change" | "resume"; version?: string }) => Promise<unknown>;
    getLocalRoteiroSource?: (id: string) => Promise<{ configured: boolean; name: string }>;
    pickLocalRoteiroSource?: (id: string) => Promise<{ configured: boolean; name: string } | null>;
    readLocalRoteiroSource?: (id: string) => Promise<{ changed: boolean; name: string; content?: string; lastModified: number } | null>;
    getLocalMusicSource?: (stationId: string) => Promise<{ configured: boolean; name: string }>;
    pickLocalMusicSource?: (stationId: string) => Promise<{ configured: boolean; name: string } | null>;
    readLocalMusicSource?: (stationId: string) => Promise<{ changed: boolean; name: string; content?: string; lastModified: number } | null>;
    onLocalMusicChanged?: (callback: (stationId: string) => void) => () => void;
    initializeLocalAssets: (slug: string) => Promise<string>;
    readSharedWeather?: (stationId: string, slug: string) => Promise<string | null>;
    publishSharedWeather?: (stationId: string, slug: string, xml: string) => Promise<boolean | null>;
    readSharedXml?: (stationId: string, slug: string, filename: string) => Promise<string | null>;
    publishSharedXml?: (stationId: string, slug: string, filename: string, xml: string) => Promise<boolean | null>;
    getNativeConsumption?: () => Promise<Record<string, number>>;
    getXmlPath: (slug: string, filename: string) => Promise<string>;
    saveXml: (slug: string, filename: string, content: string) => Promise<string>;
    readXml: (slug: string, filename: string) => Promise<string | null>;
    cacheImage: (url: string, hint: string, slug: string, refresh?: boolean) => Promise<string | null>;
    cacheImageFileUrl: (url: string, hint: string, slug: string) => Promise<string | null>;
    getCachedImageFileUrl: (url: string, hint: string, slug: string) => Promise<string | null>;
    saveLocalImage: (slug: string, bytes: ArrayBuffer, contentType: string, hint: string) => Promise<string>;
    getWindowState: () => Promise<{ auxiliary: boolean; fullscreen: boolean }>;
    toggleFullscreen: () => Promise<boolean>;
  };
}

interface ImportMetaEnv { readonly VITE_HOUSEMIX_SMART_SYNC_PILOT?: string; }
