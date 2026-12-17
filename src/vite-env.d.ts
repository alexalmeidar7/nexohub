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

interface Window {
  showOpenFilePicker?: (options?: any) => Promise<FileSystemFileHandle[]>;
  houseMixDesktop?: {
    isDesktop: true;
    localMusic?: (operation: "status" | "login" | "logout" | "list" | "enqueue" | "flush" | "catalog" | "save-curiosity" | "save-blocked" | "import-curiosities", value?: unknown) => Promise<unknown>;
    onLocalMusic?: (callback: (snapshot: unknown) => void) => () => void;
    onLocalMusicXmlStatus?: (callback: (status: {path:string;ok:boolean}) => void) => () => void;
    onLocalMusicStatus?: (callback: (status: unknown) => void) => () => void;
    localPrograms?: (operation: "status" | "login" | "logout" | "list" | "write" | "watch" | "unwatch" | "media", value?: unknown) => Promise<unknown>;
    onLocalPrograms?: (callback: (snapshot: unknown) => void) => () => void;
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
    platform: string;
    version: string;
    openExternal: (url: string) => Promise<boolean>;
    onPlayerOAuthCallback: (callback: (url: string) => void) => () => void;
    getAppVersion: () => Promise<string>;
    getDeviceIdentity?: () => Promise<{ deviceId: string; deviceName: string }>;
    getLanRole?: (stationId: string) => Promise<{selected:"principal"|"secondary"; effective:"cloud"|"lan"; lanActive:boolean; transport:string; message:string}>;
    setLanRole?: (stationId:string, role:"principal"|"secondary") => Promise<{selected:"principal"|"secondary"; effective:"cloud"|"lan"; lanActive:boolean; transport:string; message:string}>;
    onLanRoleChanged?: (callback:(status:{stationId:string;selected:"principal"|"secondary";effective:"cloud"|"lan";lanActive:boolean;transport:string;message:string})=>void)=>()=>void;
    getStartWithWindows: () => Promise<{ enabled: boolean; supported: boolean }>;
    setStartWithWindows: (enabled: boolean) => Promise<{ enabled: boolean; supported: boolean }>;
    getUpdateStatus: () => Promise<HouseMixDesktopUpdateStatus>;
    onUpdateStatus: (callback: (status: HouseMixDesktopUpdateStatus) => void) => () => void;
    downloadUpdate: () => Promise<boolean>;
    installUpdate: () => Promise<boolean>;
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
