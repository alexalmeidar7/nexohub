import { useEffect, useState } from "react";
import { Building2, CalendarDays, CloudRain, Download, FileText, Film, Gift, Globe, HelpCircle, Image, Link2, MessageCircle, MessageSquareQuote, Mic2, MonitorPlay, Music, Radio, ScrollText, Scissors, Settings, Share2, Siren, Swords, Tag, TrendingUp, Users, X, type LucideIcon } from "lucide-react";
import type { MusicReaderStatus } from "./MusicaNoAr";

const PAGES: Record<string, [string, LucideIcon]> = {
  redessociais: ["Redes Sociais", Share2], site: ["Gestor de Site", Globe], playerconfig: ["Configuração do Player", Settings], preroll: ["ADS", Film], testemunhais: ["Citações", MessageSquareQuote],
  promocoes: ["Promoções", Tag], logos: ["Logos", Image], configtelapromo: ["Config Módulo Locutor", Settings], broadcast: ["Broadcast", Radio], cenario: ["Cenários", MonitorPlay], batalha: ["Batalha Musical", Swords],
  enquete: ["Enquete", HelpCircle], quiz: ["Quiz", HelpCircle], cortevideo: ["Editor de Vídeo", Scissors], nexoplugins: ["Downloads", Download], linkbio: ["Link Bio", Link2], sorteios: ["Sorteios", Gift], blitz: ["Blitz", Siren],
  noticias: ["Roteiro de Programa", FileText], musica: ["Música no Ar", Music], agenda: ["Agenda", CalendarDays], clientes: ["Clientes", Building2], apresentadores: ["Participantes", Mic2], ouvintes: ["Ouvintes", Users],
  programas: ["Programas", Radio], previsao: ["Cidade Tempo", CloudRain], configuracoes: ["Configurações", Settings], chatbot: ["Chatbot & Atendimento", MessageCircle], relatorios: ["Relatórios", TrendingUp], tp: ["Teleprompter", ScrollText],
};
/** The light of the music reader: reading, slow or stopped for more than a minute. */
export const readerLight = (status: MusicReaderStatus | null, now = Date.now()): [string, string] => status?.healthy ? ["#34d399", "Lendo a música"] : status?.localReadAt && now - Number(new Date(status.localReadAt)) > 60_000 ? ["#ef4444", "Leitura parada"] : ["#fde047", "Aguardando leitura"];

/** Minimized pages at the bottom of the home: the click opens the page as it was left, the X closes it. */
export default function WindowDock({ pages, music, onOpen, onClose }: { pages: string[]; music: MusicReaderStatus | null; onOpen: (page: string) => void; onClose: (page: string) => void }) {
  const [, tick] = useState(0);
  const watching = pages.includes("musica");
  useEffect(() => { if (!watching) return; const timer = window.setInterval(() => tick(value => value + 1), 10_000); return () => window.clearInterval(timer); }, [watching]);
  if (!pages.length) return null;
  const [light, reading] = readerLight(music);
  return <div role="toolbar" aria-label="Páginas minimizadas" className="pointer-events-none fixed bottom-5 left-1/2 z-[45] flex -translate-x-1/2 flex-wrap items-center justify-center gap-2.5 p-1" style={{ width: "max-content", maxWidth: "calc(100vw - 120px)" }}>
    {pages.map(page => { const [name, Icon] = PAGES[page] ?? [page, Radio];
      return <div key={page} className="pointer-events-auto flex h-10 items-center rounded-full bg-[#0055ff] pr-2 text-white transition-colors duration-200 animate-in slide-in-from-bottom-3 hover:bg-[#0047d4]">
        <button type="button" onClick={() => onOpen(page)} title={page === "musica" ? `Abrir ${name}. ${reading}` : `Abrir ${name}`} className="flex h-full items-center gap-2.5 rounded-full pl-4 pr-2.5 text-[13px] font-semibold">
          <Icon size={16}/><span className="max-w-[220px] truncate" style={{ color: "#fff" }}>{name}</span>
          {page === "musica" && <span role="img" aria-label={reading} className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: light }}/>}
        </button>
        <button type="button" onClick={() => onClose(page)} aria-label={`Fechar ${name}`} title="Fechar" className="grid h-6 w-6 place-items-center rounded-full text-white/80 hover:bg-white/20 hover:text-white"><X size={14} strokeWidth={2.5}/></button>
      </div>; })}
  </div>;
}
