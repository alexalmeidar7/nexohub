export type Program = { id:string; nome:string; ativo:boolean; deleted_at?:string|null; variavel?:boolean; data_variavel?:string|null; dias_semana?:string[]; horario_inicio?:string; horario_fim?:string; descricao?:string|null };
export type Agenda = { data:string; recorrencia?:string|null; periodo_inicio?:string|null; periodo_fim?:string|null; status?:string|null; tipo_evento?:string|null; excecoes?:unknown };
const fmt = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
export function dateInRadio(d:Date) { const p=fmt.formatToParts(d);return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value).join('-'); }
export function addDays(date:string,n:number){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function easter(y:number){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;return `${y}-${String(Math.floor(n/31)).padStart(2,'0')}-${String(n%31+1).padStart(2,'0')}`;}
export function holiday(date:string){const y=Number(date.slice(0,4)),s=date.slice(5);if(['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'].includes(s))return true;const e=easter(y);return [-48,-47,-46,-2,0,60].some(n=>addDays(e,n)===date);}
const names=['domingo','segunda','terca','quarta','quinta','sexta','sabado'];
function weekday(date:string){return new Date(date+'T12:00:00Z').getUTCDay();}
function normalize(v:unknown){return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();}
export function planLive(p:Program, agenda:Agenda[], date:string){
  if(!p.ativo||p.deleted_at||holiday(date))return null;
  const day=weekday(date);
  if(p.variavel){if(p.data_variavel!==date)return null;}else if(!p.dias_semana?.some(x=>{const v=normalize(x);return v===String(day)||v===names[day]||v===names[day].slice(0,3)||v===names[day]+'-feira';}))return null;
  for(const a of agenda){
    const relevant=a.data===date||(a.recorrencia&&a.recorrencia!=='unico'&&(!a.periodo_inicio||a.periodo_inicio<=date)&&(!a.periodo_fim||a.periodo_fim>=date));
    if(!relevant)continue;
    if(a.data===date&&['cancelado','concluido'].includes(normalize(a.status)))return null;
    if(Array.isArray(a.excecoes)&&a.excecoes.some(x=>x?.data===date&&x.acao!=='manter'))return null;
  }
  const valid=(v?:string)=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v);
  if(!valid(p.horario_inicio)||!valid(p.horario_fim))return null;
  const start=new Date(`${date}T${p.horario_inicio!.slice(0,5)}:00-03:00`),end=new Date(`${date}T${p.horario_fim!.slice(0,5)}:00-03:00`);
  if(end<=start)end.setUTCDate(end.getUTCDate()+1);
  return {start:start.toISOString(),end:end.toISOString()};
}
