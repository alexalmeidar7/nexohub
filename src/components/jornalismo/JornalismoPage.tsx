import { useEffect, useState } from "react";
import { FileText, Newspaper } from "lucide-react";
import RoteiroPrograma from "../RoteiroPrograma";
import AutoPautaPage from "./AutoPautaPage";

type Section = "roteiros" | "pauta";
/** Jornalismo: the scripts of the programmes and the Auto Pauta. Both stay open while one of them shows. */
export default function JornalismoPage({ effectiveUserId }: { effectiveUserId?: string }) {
  const [section, setSection] = useState<Section>(() => { try { return localStorage.getItem("housemix:jornalismo") === "pauta" ? "pauta" : "roteiros"; } catch { return "roteiros"; } }), [waiting, setWaiting] = useState(0);
  useEffect(() => { try { localStorage.setItem("housemix:jornalismo", section); } catch { /* not kept */ } }, [section]);
  const item = (key: Section, icon: React.ReactNode, name: string, text: string) => <button type="button" aria-current={section === key ? "page" : undefined} onClick={() => setSection(key)} className={"flex flex-1 items-center gap-3 !rounded-xl !px-3 !py-3 text-left lg:w-full lg:flex-none " + (section === key ? "bg-[#0055ff] text-white" : "text-[#0a2540] hover:bg-[#eaf0fa]")}>{icon}<span className="min-w-0"><span className="block text-[15px] font-bold leading-tight">{name}</span><span className={"mt-0.5 hidden truncate text-[12.5px] sm:block " + (section === key ? "text-white" : "text-[#4a5b73]")}>{text}</span></span></button>;
  return <div className="flex h-full min-h-0 flex-col bg-[#f8fafc] lg:flex-row" style={{ fontFamily: "'Montserrat', sans-serif" }}>
    <nav aria-label="Jornalismo" className="flex shrink-0 gap-1.5 border-b border-[#e6ebf3] bg-white p-3 lg:w-[226px] lg:flex-col lg:border-b-0 lg:border-r lg:py-5">
      <h2 className="mb-2 hidden px-3 text-[20px] font-extrabold !normal-case !tracking-tight !text-[#0a2540] lg:block">Jornalismo</h2>
      {item("roteiros", <FileText size={20} className="shrink-0"/>, "Roteiros", "Programas da rádio")}
      {item("pauta", <Newspaper size={20} className="shrink-0"/>, "Auto Pauta", waiting ? `${waiting} ${waiting === 1 ? "notícia esperando" : "notícias esperando"}` : "Notícias das fontes")}
    </nav>
    <div className={"custom-housemix-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-3 md:p-6 " + (section === "roteiros" ? "" : "hidden")}><RoteiroPrograma effectiveUserId={effectiveUserId}/></div>
    <div className={"min-h-0 min-w-0 flex-1 " + (section === "pauta" ? "" : "hidden")}><AutoPautaPage visible={section === "pauta"} onCount={setWaiting}/></div>
  </div>;
}
