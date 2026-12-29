import { Download, FolderOpen, X } from "lucide-react";
import { toast } from "sonner";
import { askEditor, problem, size, type Done, type EditorState } from "@/lib/videoEditor";

const Thumb = ({ src }: { src: string | null }) => <span className="ve-thumb">{src && <img src={src} alt="" loading="lazy" onError={event => { event.currentTarget.style.visibility = "hidden"; }}/>}</span>;
/** The queue and the videos that are ready, in the three steps of the editor. */
export default function VideoRenders({ state }: { state: EditorState }) {
  const act = (operation: string, id: string, done = "") => void askEditor(operation, id).then(value => { if (value && done) toast.success(done); }, reason => toast.error(problem(reason)));
  const when = (item: Done) => { const at = new Date(item.at); return `${at.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`; };
  const waiting = state.queue.filter(job => job.state !== "failed").length;
  return <div className="ve-bottom">
    <section className="ve-card" aria-label="Fila do render"><h3>Fila do render {waiting > 0 && <span className="ve-dim">{waiting}</span>}</h3><div>
      {!state.queue.length && <p className="ve-dim">Nada na fila. Você pode fechar esta página que o render continua.</p>}
      {state.queue.map(job => <div key={job.id} className="ve-job"><Thumb src={job.thumb}/><div className="ve-g"><b>{job.name}</b>
        <small>{job.format}, {job.state === "failed" ? problem(job.reason) : job.state === "queued" ? "na fila" : job.step === "download" ? "baixando o trecho" : "renderizando"}</small>
        {job.state === "working" && <div className="ve-bar" role="progressbar" aria-valuenow={job.percent} aria-valuemin={0} aria-valuemax={100} aria-label={job.name}><i style={{ width: job.percent + "%" }}/></div>}</div>
        {job.state === "working" && <strong>{job.percent}%</strong>}{job.state === "failed" && <button type="button" className="ve-link" onClick={() => act("retry", job.id)}>Tentar de novo</button>}
        <button type="button" className="ve-icon" aria-label={`Cancelar ${job.name} ${job.format}`} title="Cancelar" onClick={() => act("cancel", job.id)}><X size={17}/></button></div>)}</div></section>
    <section className="ve-card" aria-label="Vídeos renderizados"><h3>Vídeos renderizados</h3><div>
      {!state.history.length && <p className="ve-dim">Os vídeos prontos aparecem aqui.</p>}
      {state.history.map(item => <div key={item.id} className="ve-job"><Thumb src={item.thumb}/><div className="ve-g"><b>{item.name}</b><small>{item.missing ? "O arquivo saiu da pasta" : `${item.format}, ${when(item)}, ${size(item.size)}`}</small></div>
        {!item.missing && <><button type="button" className="ve-link" onClick={() => act("show", item.id)}><FolderOpen size={16}/>Abrir pasta</button><button type="button" className="ve-tint" onClick={() => act("save", item.id, "Vídeo salvo")}><Download size={16}/>Baixar</button></>}
        <button type="button" className="ve-icon" aria-label={`Tirar ${item.name} ${item.format} da lista`} title="Tirar da lista (o arquivo fica)" onClick={() => act("forget", item.id)}><X size={17}/></button></div>)}</div></section>
  </div>;
}
