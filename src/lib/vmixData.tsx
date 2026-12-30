import { createContext, useContext, useMemo, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import { createLocalTableClient, type LocalTables } from "./localTableClient";
import { setVmixAuditStation } from "./vmixInteractionAudit";

/** Same id as stationSettingsId in the local API (infra/offline-first/api/commercial-data.mjs). */
export const STATION_SETTINGS_ID = "70beb01c-ea85-4087-a149-77f61ab2e937";

type Client = Pick<typeof supabase, "from" | "rpc">;
type VmixData = { client: Client; local: boolean; ownerId: string | null; request?: LocalProgramsRequest };
const VmixDataContext = createContext<VmixData>({ client: supabase, local: false, ownerId: null });
export const useVmixData = () => useContext(VmixDataContext);

type LocalProgram = { id: string; data?: Record<string, unknown> } & Record<string, unknown>;
// Tables the vMix screens read and write, mapped to the station's local database.
export function vmixLocalTables(programs: () => LocalProgram[] | Promise<LocalProgram[]>): LocalTables {
  return {
    vmix_connections: { domain: "vmix-connections", readOnly: ["last_state", "last_inputs", "last_synced_at", "ndi_sources"] },
    custom_vmix_buttons: { domain: "vmix-buttons" },
    preset_commands: { domain: "vmix-presets" },
    agenda_eventos: { domain: "agenda", ignoreWrites: true },
    // Names and photos of the presenters and the logo of the station, read only.
    apresentadores: { domain: "presenters", ignoreWrites: true },
    empresa_config: { domain: "station-profile", ignoreWrites: true },
    // Program data belongs to the Programas tab (its own versions); edits from vMix are not applied here.
    programas: { rows: async () => (await programs()).map(row => ({ ...(row.data ?? row), id: row.id })), ignoreWrites: true },
    // Shortcuts, input mapping and the legacy connection, one record per station.
    user_settings: { domain: "station-settings", singletonId: STATION_SETTINGS_ID },
  };
}

/** Plano A: vMix screens read and write the local database instead of the cloud. */
// Programs as stored locally (snake_case columns, as the vMix screens read them).
async function localPrograms(request: LocalProgramsRequest): Promise<LocalProgram[]> {
  const snapshot = await request("list") as { programs?: { id: string; data: Record<string, unknown> }[] };
  if (!Array.isArray(snapshot?.programs)) throw new Error("invalid_local_programs");
  return snapshot.programs;
}
export function LocalVmixData({ request, ownerId, children }: {
  request: LocalProgramsRequest; ownerId: string; children: ReactNode;
}) {
  const value = useMemo<VmixData>(() => (setVmixAuditStation(request as unknown as Parameters<typeof setVmixAuditStation>[0]), {
    client: createLocalTableClient(request, ownerId, vmixLocalTables(() => localPrograms(request))) as unknown as Client,
    local: true, ownerId, request,
  }), [request, ownerId]);
  return <VmixDataContext.Provider value={value}>{children}</VmixDataContext.Provider>;
}
