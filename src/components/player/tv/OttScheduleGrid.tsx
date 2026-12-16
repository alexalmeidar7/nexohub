import { useEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { Undo2, Clock3, ChevronLeft, ChevronRight } from "lucide-react";
import "./OttScheduleGrid.css";

type Programa = {
  id?: string;
  nome: string;
  horario_inicio?: string | null;
  horario_fim?: string | null;
  dias_semana?: string[] | null;
  ativo?: boolean | null;
  variavel?: boolean | null;
  data_variavel?: string | null;
  estudio?: string | null;
  apresentador?:string|null;
  apresentador_id?: string | null;
  apresentadores_ids?: string[] | null;
  foto?: string | null;
  capa?: string | null;
  thumb?: string | null;
};

type Apresentador = { id?: string; nome?: string; foto?: string | null };

type Props = {
  programs: Programa[];
  presenters?: Apresentador[];
  studio?: string | null;
  currentProgramId?: string | null;
  onClose: () => void;
};

type Segmento = {
  programa: Programa;
  inicio: number;
  fim: number;
  noAr: boolean;
  foto: string | null;
  chave: string;
};

const INTERVALO = 30;
const DIA_MINUTOS = 24 * 60;
const NOMES_CURTOS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const NOMES_LONGOS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const DIAS = Array.from({ length: 48 }, (_, index) => index * INTERVALO);

function normalizar(valor: string): string {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function horarioMinutos(valor: string | null | undefined): number | null {
  if (!valor) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(valor);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? h * 60 + m : null;
}

function horario(valor: number): string {
  const minutos = Math.max(0, Math.min(DIA_MINUTOS, valor));
  return `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
}

function dataLocal(data: Date): string {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}

function estaNoDia(programa: Programa, data: Date): boolean {
  if (programa.ativo === false) return false;
  if (programa.variavel) {
    return !!programa.data_variavel && programa.data_variavel.slice(0, 10) === dataLocal(data);
  }
  const dias = programa.dias_semana || [];
  if (!Array.isArray(dias) || dias.length === 0) return true;
  const indice = data.getDay();
  const curto = normalizar(NOMES_CURTOS[indice]);
  const longo = normalizar(NOMES_LONGOS[indice]);
  return dias.some((dia) => {
    const valor = normalizar(String(dia));
    return valor === curto || valor === longo || valor === String(indice);
  });
}

function fotoPrograma(programa: Programa, apresentadores: Map<string, string>): string | null {
  const ids = [programa.apresentador_id, ...(Array.isArray(programa.apresentadores_ids) ? programa.apresentadores_ids : [])];
  for (const id of ids) {
    if (id && apresentadores.has(String(id))) return apresentadores.get(String(id)) || null;
  }
  return programa.foto || programa.capa || programa.thumb || null;
}

function montarDia(programas: Programa[], data: Date, indiceDia: number, atual?: string | null, fotos?: Map<string, string>): Segmento[] {
  const anterior = new Date(data);
  anterior.setDate(anterior.getDate() - 1);
  const resultado: Segmento[] = [];
  for (const programa of programas) {
    const inicio = horarioMinutos(programa.horario_inicio);
    const fim = horarioMinutos(programa.horario_fim);
    if (inicio === null || fim === null || inicio === fim) continue;
    const atravessaMeiaNoite = fim < inicio;
    const ativoHoje = estaNoDia(programa, data);
    const ativoOntem = estaNoDia(programa, anterior);
    const foto = fotoPrograma(programa, fotos || new Map());
    if (ativoHoje) {
      resultado.push({
        programa,
        inicio,
        fim: atravessaMeiaNoite ? DIA_MINUTOS : fim,
        foto,
        noAr: indiceDia === 0 && !!atual && programa.id === atual,
        chave: `${dataLocal(data)}-${programa.id || programa.nome}-inicio`,
      });
    }
    if (atravessaMeiaNoite && ativoOntem) {
      resultado.push({
        programa,
        inicio: 0,
        fim,
        foto,
        noAr: indiceDia === 0 && !!atual && programa.id === atual,
        chave: `${dataLocal(data)}-${programa.id || programa.nome}-continua`,
      });
    }
  }
  return resultado.sort((a, b) => a.inicio - b.inicio);
}

export default function OttScheduleGrid({ programs, presenters = [], studio, currentProgramId, onClose }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const hoje = useMemo(() => {
    const agora = new Date();
    // O fuso de Brasilia e usado pelo proprio Player para a programacao.
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(agora);
    const valor = (tipo: string) => partes.find(p => p.type === tipo)?.value || "";
    return new Date(Number(valor("year")), Number(valor("month")) - 1, Number(valor("day")), 12);
  }, []);

  const datas = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const data = new Date(hoje);
    data.setDate(hoje.getDate() + index);
    return data;
  }), [hoje]);

  const programasEstudio = useMemo(() => {
    const ativos = programs.filter(p => p.ativo !== false);
    if (!studio) return ativos;
    const correspondentes = ativos.filter(p => !p.estudio || p.estudio === studio);
    return correspondentes.length ? correspondentes : ativos;
  }, [programs, studio]);
  const fotos = useMemo(() => new Map(presenters
    .filter(p => p.id && p.foto)
    .map(p => [String(p.id), String(p.foto)] as const)), [presenters]);
  const colunas = useMemo(() => datas.map((data, index) => montarDia(programasEstudio, data, index, currentProgramId, fotos)),
    [datas, programasEstudio, currentProgramId, fotos]);

  useEffect(() => {
    const target = viewport.current;
    if (!target) return;
    const partes = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date());
    const valor = (tipo: string) => Number(partes.find(p => p.type === tipo)?.value || 0);
    const minutos = valor("hour") * 60 + valor("minute");
    const slot = target.querySelector<HTMLElement>(".nexo-grade-horario");
    const altura = slot?.getBoundingClientRect().height || 48;
    target.scrollTop = Math.max(0, Math.floor(minutos / 30) * altura - target.clientHeight / 2);
    const live = target.querySelector<HTMLButtonElement>(".nexo-grade-programa[data-ao-vivo='true']");
    (live || closeRef.current)?.focus({ preventScroll: true });
  }, []);

  const navega = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key))) return;
    const alvo = event.target as HTMLElement;
    const atual = alvo.closest<HTMLButtonElement>(".nexo-grade-programa");
    if (!atual) return;
    const dia = Number(atual.dataset.dia);
    const minuto = Number(atual.dataset.minuto);
    const todos = Array.from(viewport.current?.querySelectorAll<HTMLButtonElement>(".nexo-grade-programa") || []);
    let opcoes = todos.filter(button => button !== atual);
    if (event.key === "ArrowUp") opcoes = opcoes.filter(b => Number(b.dataset.dia) === dia && Number(b.dataset.minuto) < minuto);
    if (event.key === "ArrowDown") opcoes = opcoes.filter(b => Number(b.dataset.dia) === dia && Number(b.dataset.minuto) > minuto);
    if (event.key === "ArrowLeft") opcoes = opcoes.filter(b => Number(b.dataset.dia) < dia);
    if (event.key === "ArrowRight") opcoes = opcoes.filter(b => Number(b.dataset.dia) > dia);
    if (!opcoes.length) return;
    opcoes.sort((a,b) => {
      const pontuacao = (button: HTMLButtonElement) =>
        Math.abs(Number(button.dataset.dia) - dia) * (event.key === "ArrowUp" || event.key === "ArrowDown" ? 10000 : 1440)
        + Math.abs(Number(button.dataset.minuto) - minuto);
      return pontuacao(a) - pontuacao(b);
    });
    event.preventDefault();
    opcoes[0]?.focus({ preventScroll: true });
    opcoes[0]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  };

  const horarioAgora = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const horaAtual = Number(horarioAgora.find(p => p.type === "hour")?.value || 0);
  const minutoAtual = Number(horarioAgora.find(p => p.type === "minute")?.value || 0);
  const slotAtual = Math.floor((horaAtual * 60 + minutoAtual) / INTERVALO) * INTERVALO;

  const superficie = { "--nexo-grade-step": "calc(56 * var(--ott-u))" } as CSSProperties;

  return <section className="nexo-grade-agenda" role="dialog" aria-modal="true" aria-label="Grade de programação de sete dias">
    <button ref={closeRef} type="button" className="nexo-grade-voltar ott-standard-back" onClick={onClose} aria-label="Fechar grade de programação">
      <Undo2 aria-hidden="true" strokeWidth={2.5} />
    </button>
    <div className="nexo-grade-moldura" style={superficie}>
      <div className="nexo-grade-cabecalho">
        <div className="nexo-grade-relogio" aria-label="Horários do dia"><Clock3 aria-hidden="true" strokeWidth={1.7}/></div>
        {datas.map((data, indice) => <div key={dataLocal(data)} className="nexo-grade-dia-titulo">
          <strong>{indice === 0 ? "hoje" : NOMES_CURTOS[data.getDay()]}</strong>
          <span>{String(data.getDate()).padStart(2, "0")}/{String(data.getMonth() + 1).padStart(2, "0")}</span>
        </div>)}
      </div>
      <div ref={viewport} className="nexo-grade-rolagem" data-ott-scroll onKeyDown={navega} tabIndex={-1}>
        <div className="nexo-grade-corpo">
          <div className="nexo-grade-escala" aria-label="Horários em intervalos de trinta minutos">
            {DIAS.map(minuto => <div key={minuto} className="nexo-grade-horario" role="gridcell" tabIndex={0} data-atual={minuto === slotAtual ? "true" : "false"}>
              <time>{horario(minuto)}</time>
            </div>)}
          </div>
          {colunas.map((segmentos, dia) => <div key={dataLocal(datas[dia])} className="nexo-grade-coluna">
            {segmentos.map(segmento => <button key={segmento.chave}
              className="nexo-grade-programa"
              type="button"
              data-dia={dia}
              data-minuto={segmento.inicio}
              data-ao-vivo={segmento.noAr ? "true" : "false"}
              data-curto={segmento.fim - segmento.inicio <= 45 ? "true" : "false"}
              style={{
                top: `calc(${segmento.inicio / 30} * var(--nexo-grade-step))`,
                height: `calc(${Math.max(15, segmento.fim - segmento.inicio) / 30} * var(--nexo-grade-step) - calc(16 * var(--ott-u)))`,
              }}
              aria-label={`${segmento.programa.nome}, ${horario(segmento.inicio)} até ${horario(segmento.fim)}, ${NOMES_LONGOS[datas[dia].getDay()]}${segmento.noAr ? ", no ar" : ""}`}>
              {segmento.foto && <img className="nexo-grade-foto" src={segmento.foto} alt="" loading="lazy" />}
              <span className="nexo-grade-conteudo">
                <strong>{segmento.programa.nome}</strong>
                {segmento.noAr && <span className="nexo-grade-no-ar">no ar</span>}
                <small>{horario(segmento.inicio)}–{horario(segmento.fim)}</small>
              </span>
            </button>)}
          </div>)}
        </div>
      </div>
      {!programasEstudio.length && <p className="nexo-grade-vazia">Nenhum programa cadastrado para esta rádio.</p>}
    </div>
  </section>;
}

export function upcoming(programs: Programa[], now: Date, studio?: string|null) {
  const parts = new Intl.DateTimeFormat("en-GB", {timeZone:"America/Sao_Paulo",year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",hourCycle:"h23"}).formatToParts(now);
  const num=(key:string)=>Number(parts.find(p=>p.type===key)?.value);
  const minute=num("hour")*60+num("minute");
  const active=programs.filter(p=>p.ativo!==false);
  const local=active.filter(p=>!studio||!p.estudio||p.estudio===studio);
  return Array.from({length:7},(_,offset)=>{
    const date=new Date(num("year"),num("month")-1,num("day")+offset,12);
    return (local.length?local:active).flatMap(program=>{
      const start=horarioMinutos(program.horario_inicio);
      if(start===null||(!offset&&start<=minute)||!estaNoDia(program,date))return [];
      return [{program,start,label:(offset?NOMES_CURTOS[date.getDay()]+" · ":"")+horario(start)}];
    }).sort((a,b)=>a.start-b.start||Number(!!b.program.variavel)-Number(!!a.program.variavel))
      .filter((slot,i,all)=>!i||slot.start!==all[i-1].start);
  }).flat();
}

export function UpcomingPrograms({programs,presenters=[],studio,currentProgramId,onClose}:Props) {
 const list=useRef<HTMLDivElement>(null);
 const rows=useMemo(()=>{
   const future=upcoming(programs,new Date(),studio);
   const current=currentProgramId?programs.find(p=>p.id===currentProgramId):undefined;
   return current?[{program:current,start:horarioMinutos(current.horario_inicio)??0,label:"Agora · "+(current.horario_inicio?.slice(0,5)||"")},...future]:future;
 },[programs,studio,currentProgramId]);
 const names=new Map(presenters.map(person=>[person.id,person.nome]));
 const move=(i:number)=>{
   if(i<0)return onClose();
   const node=list.current?.children[Math.min(i,rows.length-1)] as HTMLElement|undefined;
   if(!node||!list.current)return;
   node.focus({preventScroll:true});
   list.current.scrollTo({left:node.offsetLeft-(list.current.firstElementChild as HTMLElement).offsetLeft,behavior:"smooth"});
 };
 useEffect(()=>{const focus=()=>{(list.current?.querySelector("article")||list.current)?.focus({preventScroll:true})};focus();const frame=requestAnimationFrame(focus);return()=>cancelAnimationFrame(frame)},[]);
 const shift=(direction:number)=>{const el=list.current;if(!el)return;const first=el.firstElementChild as HTMLElement|null;if(!first)return;const pitch=first.getBoundingClientRect().width+parseFloat(getComputedStyle(el).gap||"0");el.scrollBy({left:direction*pitch,behavior:"smooth"});};
 return <div className="r30-upcoming" role="dialog" aria-modal="true" aria-label="Próximos programas" data-r30-arrows>
  <button type="button" className="r05-schedule-prev" aria-label="Programas anteriores" onClick={()=>shift(-1)}><ChevronLeft/></button>
  <div ref={list} data-ott-scroll tabIndex={-1}>{rows.length?rows.map(({program,label},i)=>{
    const people=program.apresentadores_ids?.length?program.apresentadores_ids:[program.apresentador_id];
    const host=people.map(id=>id&&names.get(id)).filter(Boolean).join(" · ")||program.apresentador;
    return <article key={i} tabIndex={0} onClick={()=>move(i)} onKeyDown={e=>{
      if(!e.key.startsWith("Arrow"))return;
      e.preventDefault();e.stopPropagation();
      if(e.key==="ArrowLeft"||e.key==="ArrowRight")move(i+(e.key==="ArrowRight"?1:-1));
    }}><time>{label}</time><strong>{program.nome}</strong><small>{host}</small></article>
  }):<p>Nenhum próximo programa cadastrado</p>}</div>
  <button type="button" className="r05-schedule-next" aria-label="Próximos programas" onClick={()=>shift(1)}><ChevronRight/></button>
 </div>;
}
