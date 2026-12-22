import { useMemo } from "react";
import { useLocalCommercial, type LocalProgramsRequest } from "@/hooks/useLocalCommercial";

type Sample = { id: string; at: string; program: string; audio: number; video: number };
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const when = (iso: string) => { const date = new Date(iso); return Number.isFinite(date.getTime()) ? date.toLocaleString("pt-BR") : "—"; };

/**
 * Plano A: audience history imported from the cloud (last 12 months), read-only.
 * Live listener counts and the players' chat come from the cloud and are not available here.
 */
export default function LocalAudienceHistory({ request }: { request: LocalProgramsRequest }) {
  const { rows, loading, error } = useLocalCommercial("audience-history", request);
  const samples = useMemo<Sample[]>(() => rows.map(row => ({
    id: row.id, at: String(row.data.created_at ?? ""), program: String(row.data.programa ?? "") || "Sem programa",
    audio: number(row.data.audio), video: number(row.data.video),
  })).sort((a, b) => b.at.localeCompare(a.at)), [rows]);
  const byProgram = useMemo(() => {
    const groups = new Map<string, { count: number; audio: number; video: number; peak: number }>();
    for (const sample of samples) {
      const group = groups.get(sample.program) ?? { count: 0, audio: 0, video: 0, peak: 0 };
      group.count++; group.audio += sample.audio; group.video += sample.video;
      group.peak = Math.max(group.peak, sample.audio + sample.video);
      groups.set(sample.program, group);
    }
    return [...groups.entries()].map(([program, group]) => ({ program, ...group })).sort((a, b) => b.count - a.count).slice(0, 20);
  }, [samples]);

  return <section aria-label="Histórico de audiência" className="space-y-4 text-sm">
    <p className="text-muted-foreground">Histórico dos últimos 12 meses importado do Supabase (somente leitura). A contagem de ouvintes ao vivo e o chat dos players dependem da nuvem e ficam indisponíveis no Plano A.</p>
    {error && <p role="alert">{error}</p>}
    {loading ? <p role="status">Carregando histórico local…</p> : !samples.length ? <p role="status">Nenhum registro de audiência importado.</p> : <>
      <p><strong>{samples.length}</strong> registros, de {when(samples[samples.length - 1].at)} a {when(samples[0].at)}.</p>
      <table className="w-full text-left" aria-label="Audiência por programa">
        <thead><tr><th>Programa</th><th>Registros</th><th>Áudio (média)</th><th>Vídeo (média)</th><th>Pico</th></tr></thead>
        <tbody>{byProgram.map(item => <tr key={item.program}>
          <td>{item.program}</td><td>{item.count}</td><td>{format.format(item.audio / item.count)}</td><td>{format.format(item.video / item.count)}</td><td>{item.peak}</td>
        </tr>)}</tbody>
      </table>
      <table className="w-full text-left" aria-label="Últimos registros">
        <thead><tr><th>Quando</th><th>Programa</th><th>Áudio</th><th>Vídeo</th></tr></thead>
        <tbody>{samples.slice(0, 50).map(item => <tr key={item.id}><td>{when(item.at)}</td><td>{item.program}</td><td>{item.audio}</td><td>{item.video}</td></tr>)}</tbody>
      </table>
    </>}
  </section>;
}
