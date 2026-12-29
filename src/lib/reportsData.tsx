import { createContext, useContext, useMemo, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { LocalProgramsRequest, CommercialDomain } from "@/hooks/useLocalCommercial";
import { createLocalTableClient, type LocalTables } from "./localTableClient";
import { setVmixAuditStation } from "./vmixInteractionAudit";

type Client = Pick<typeof supabase, "from" | "channel" | "removeChannel" | "rpc">;
type Answer = { found: number; answered: number };
export type AudienceNow = Moment & { sources: { audio: Answer; video: Answer } };
type Moment = { at: string; program: string; audio: number | null; video: number | null };
export type ReportsData = { client: Client; local: boolean; audienceNow?: () => Promise<AudienceNow> };
/** What the person can do when a streaming server does not say how many people are there. */
export function audienceWarning({ sources: { audio, video } }: AudienceNow) {
  if (!audio.found && !video.found) return "Nenhum canal ao vivo cadastrado. Cadastre os canais de áudio e vídeo em Configurações, Módulo player.";
  const mute = [!audio.answered && "áudio", !video.answered && "vídeo"].filter(Boolean).join(" e do ");
  if (!mute) return "";
  return `O servidor do ${mute} não informou quantas pessoas estão conectadas.${video.answered ? "" : " Para o vídeo, confira em Configurações a URL API espectadores de vídeo."}`;
}
const ReportsDataContext = createContext<ReportsData>({ client: supabase, local: false });
export const useReportsData = () => useContext(ReportsDataContext);

type LocalProgram = { id: string; data?: Record<string, unknown> } & Record<string, unknown>;
// Domains owned by other modules (draws, audience) are named here and answered when the local
// API serves them; otherwise the report shows that section as unavailable instead of failing.
const domain = (name: string) => name as unknown as CommercialDomain;

type Reading = { programa: string; audio: number | null; video: number | null };
async function readAudience(request: LocalProgramsRequest, days: number) {
  const now = Date.now();
  return await request("audience", { from: new Date(now - days * 86_400_000).toISOString(), to: new Date(now + 60_000).toISOString() }) as
    { samples: (Reading & { coletado_em: string })[]; peaks: (Reading & { created_at: string })[] };
}
type OldVote = { id: string; title: string; day: string | null; start: string | null; finish: string | null; options: (string | null)[]; totals: (number | string | null)[] | null; counts: (number | null)[] | null };
/** Polls and battles of the station with the votes kept with them, in the format of the online report. */
export async function localVotes(request: LocalProgramsRequest, args: { p_kind: string; p_start: string; p_end: string }) {
  const rows: OldVote[] = [];
  let after: string | undefined;
  for (let page = 0; page < 200; page++) {
    const answer = await request("interactivity-history", { kind: args.p_kind, after }) as { rows: OldVote[]; next: string | null };
    rows.push(...answer.rows);
    if (!answer.next) break;
    after = answer.next;
  }
  return rows.filter(row => row.day && row.start && row.finish && row.day >= args.p_start && row.day <= args.p_end).map(row => {
    const votes = row.counts ?? (args.p_kind === "poll" ? row.totals : null) ?? [];
    return { id: row.id, title: row.title, date: row.day!, start: row.start!.slice(0, 5), end: row.finish!.slice(0, 5),
      choices: row.options.flatMap((label, index) => typeof label === "string" && label.trim() ? [{ label, votes: Number(votes[index]) || 0 }] : []) };
  });
}

/** Reports read the local database only. Tables with no local equivalent are absent (reported as unavailable). */
export function reportsLocalTables(programs: () => Promise<LocalProgram[]>, request: LocalProgramsRequest): LocalTables {
  return {
    sorteio_premios: { domain: domain("sorteio-premios"), ignoreWrites: true },
    sorteio_sorteios: { domain: domain("sorteio-sorteios"), ignoreWrites: true },
    blitz_promocionais: { domain: "blitz", ignoreWrites: true },
    promocoes: { domain: "promotions", ignoreWrites: true },
    logos_patrocinadores: { domain: "clients", ignoreWrites: true },
    // The old history came from the cloud; from 1.0.136 on, the principal computer reads the audience by itself.
    audiencia_historico: { rows: async () => {
      const page = await request("commercial-list", domain("audience-history")).catch(() => null) as { rows?: { id: string; data?: Record<string, unknown> }[] } | null;
      const { peaks } = await readAudience(request, 395);
      return [...(page?.rows ?? []).map(row => ({ ...row.data, id: row.id })), ...peaks.map((row, index) => ({ ...row, id: "leitura-" + index }))];
    }, ignoreWrites: true },
    audiencia_amostras: { rows: async () => (await readAudience(request, 31)).samples.map((row, index) => ({ ...row, id: "amostra-" + index })), ignoreWrites: true },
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
    client: Object.assign(createLocalTableClient(request, ownerId, reportsLocalTables(() => localPrograms(request), request)), {
      rpc: async (name: string, args: Parameters<typeof localVotes>[1]) => {
        if (name !== "housemix_interaction_vote_report") return { data: null, error: { message: "local_report_unavailable" } };
        try { return { data: await localVotes(request, args), error: null }; } catch (error) { return { data: null, error: { message: String((error as Error)?.message ?? error) } }; }
      } }) as unknown as Client,
    local: true,
    audienceNow: () => request("audience", "live") as Promise<AudienceNow>,
  }), [request, ownerId]);
  return <ReportsDataContext.Provider value={value}>{children}</ReportsDataContext.Provider>;
}
