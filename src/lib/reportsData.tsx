import { createContext, useContext, useMemo, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { LocalProgramsRequest, CommercialDomain } from "@/hooks/useLocalCommercial";
import { createLocalTableClient, type LocalTables } from "./localTableClient";
import { setVmixAuditStation } from "./vmixInteractionAudit";

type Client = Pick<typeof supabase, "from" | "channel" | "removeChannel">;
export type ReportsData = { client: Client; local: boolean };
const ReportsDataContext = createContext<ReportsData>({ client: supabase, local: false });
export const useReportsData = () => useContext(ReportsDataContext);

type LocalProgram = { id: string; data?: Record<string, unknown> } & Record<string, unknown>;
// Domains owned by other modules (draws, audience) are named here and answered when the local
// API serves them; otherwise the report shows that section as unavailable instead of failing.
const domain = (name: string) => name as unknown as CommercialDomain;

/** Reports read the local database only. Tables with no local equivalent are absent (reported as unavailable). */
export function reportsLocalTables(programs: () => Promise<LocalProgram[]>): LocalTables {
  return {
    sorteio_premios: { domain: domain("sorteio-premios"), ignoreWrites: true },
    sorteio_sorteios: { domain: domain("sorteio-sorteios"), ignoreWrites: true },
    blitz_promocionais: { domain: "blitz", ignoreWrites: true },
    promocoes: { domain: "promotions", ignoreWrites: true },
    logos_patrocinadores: { domain: "clients", ignoreWrites: true },
    audiencia_historico: { domain: domain("audience-history"), ignoreWrites: true },
    programas: { rows: async () => (await programs()).map(row => ({ ...(row.data ?? row), id: row.id })), ignoreWrites: true },
  };
}

async function localPrograms(request: LocalProgramsRequest): Promise<LocalProgram[]> {
  const snapshot = await request("list") as { programs?: LocalProgram[] };
  if (!Array.isArray(snapshot?.programs)) throw new Error("invalid_local_programs");
  return snapshot.programs;
}

/** Plano A: the reports page reads the station's local database instead of the cloud. */
export function LocalReportsData({ request, ownerId, children }: { request: LocalProgramsRequest; ownerId: string; children: ReactNode }) {
  const value = useMemo<ReportsData>(() => (setVmixAuditStation(request as unknown as Parameters<typeof setVmixAuditStation>[0]), {
    client: createLocalTableClient(request, ownerId, reportsLocalTables(() => localPrograms(request))) as unknown as Client,
    local: true,
  }), [request, ownerId]);
  return <ReportsDataContext.Provider value={value}>{children}</ReportsDataContext.Provider>;
}
