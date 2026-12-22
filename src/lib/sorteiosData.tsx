import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import { createLocalTableClient, type LocalTables } from "./localTableClient";

type Client = Pick<typeof supabase, "from" | "rpc" | "storage" | "channel" | "removeChannel">;
export type SorteiosData = { client: Client; local: boolean; request: LocalProgramsRequest | null };
const SorteiosDataContext = createContext<SorteiosData>({ client: supabase, local: false, request: null });
/** The browser copy of the lists (localStorage) is a cloud-era cache: Plano A reads only the local database. */
export const sorteiosMirror = { enabled: true };
export const useSorteiosData = () => useContext(SorteiosDataContext);

type LocalProgram = { id: string; data?: Record<string, unknown> } & Record<string, unknown>;
// Tables the prize-draw screens read and write, answered by the station's local database.
export function sorteiosLocalTables(programs: () => Promise<LocalProgram[]>): LocalTables {
  return {
    sorteio_premios: { domain: "sorteio-premios" },
    sorteio_sorteios: { domain: "sorteio-sorteios" },
    sorteio_premio_programas: { domain: "sorteio-premio-programas" },
    // Listeners are imported read-only, without registration data.
    ouvintes: { domain: "ouvintes", ignoreWrites: true },
    // Programs and presenters belong to their own tabs (own versions).
    programas: { rows: async () => (await programs()).map(row => ({ ...(row.data ?? row), id: row.id })), ignoreWrites: true },
    apresentadores: { domain: "presenters", ignoreWrites: true },
  };
}

async function localPrograms(request: LocalProgramsRequest): Promise<LocalProgram[]> {
  const snapshot = await request("list") as { programs?: LocalProgram[] };
  if (!Array.isArray(snapshot?.programs)) throw new Error("invalid_local_programs");
  return snapshot.programs;
}

/** Plano A: the prize-draw screens use the local database instead of the cloud. */
export function LocalSorteiosData({ request, ownerId, children }: { request: LocalProgramsRequest; ownerId: string; children: ReactNode }) {
  sorteiosMirror.enabled = false; // before the first read of the children
  useEffect(() => () => { sorteiosMirror.enabled = true; }, []);
  const value = useMemo<SorteiosData>(() => ({
    client: createLocalTableClient(request, ownerId, sorteiosLocalTables(() => localPrograms(request))) as unknown as Client,
    local: true, request,
  }), [request, ownerId]);
  return <SorteiosDataContext.Provider value={value}>{children}</SorteiosDataContext.Provider>;
}

const MEDIA_REFERENCE = /^\/__housemix_program_media\/([a-f0-9]{64})$/;
/** Shows a prize image; in Plano A a station-media reference is resolved by the local API (never a remote URL). */
export function SorteioImage({ src, ...props }: { src: string } & Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src">) {
  const { local, request } = useSorteiosData();
  const hash = MEDIA_REFERENCE.exec(src)?.[1];
  const [resolved, setResolved] = useState<string>();
  useEffect(() => {
    let live = true; setResolved(undefined);
    if (local && request && hash) void request("media", hash).then(value => {
      if (live && typeof value === "string" && /^data:image\/(png|jpeg|gif|webp|avif);base64,/.test(value)) setResolved(value);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [local, request, hash]);
  if (local && !(hash ? resolved : /^data:image\//.test(src))) return null;
  return <img {...props} src={local && hash ? resolved : src} />;
}
