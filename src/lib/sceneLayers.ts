export type LayerKind = 'artist'|'presenter'|'sponsors';
export type Placement = {x:number;y:number;scale:number};
export type SceneContent = {gradient?:boolean;gradientStart?:string;gradientEnd?:string;gradientAngle?:number;artist?:boolean;presenter?:boolean;sponsors?:boolean;placements?:Partial<Record<LayerKind,Placement[]>>;autoGradient?:boolean;presenterMotion?:boolean;spectrum?:boolean;spectrumStyle?:SpectrumStyle;spectrumColor?:string;spectrumHeight?:number;spectrumY?:number;programPresets?:Record<string,ScenePreset>};
export type SceneLive = {audioStreamUrl?:string|null;currentProgram?:{id?:string;nome?:string;apresentadoresFotos?:string[];apresentadorFoto?:string}|null;musicData?:{titulo?:string;artista?:string;capa?:string}|null;sponsorLogos?:{logo_url:string;nome?:string}[]};
export const layerKinds:LayerKind[]=['artist','presenter','sponsors'];
export const layerLabels:Record<LayerKind,string>={artist:'Imagem do artista',presenter:'Foto do locutor',sponsors:'Logos dos patrocinadores'};
const finite=(n:unknown,f:number)=>typeof n==='number'&&Number.isFinite(n)?n:f;
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export function normalizePlacement(p:Partial<Placement>|null|undefined):Placement{return {x:clamp(finite(p?.x,50),0,100),y:clamp(finite(p?.y,50),0,100),scale:clamp(finite(p?.scale,100),10,300)}}
export function placements(c:SceneContent,kind:LayerKind):Placement[]{const a=c.placements?.[kind];return Array.isArray(a)&&a.length?a.slice(0,12).map(normalizePlacement):[{x:50,y:kind==='artist'?65:kind==='presenter'?42:20,scale:100}]}
export function setQuantity(c:SceneContent,kind:LayerKind,n:number):Placement[]{const prev=placements(c,kind),count=clamp(Math.trunc(finite(n,1)),1,12);return Array.from({length:count},(_,i)=>prev[i]||{x:100*(i+0.5)/count,y:prev[0].y,scale:prev[0].scale})}
export function mediaAt<T>(items:T[],now:number,period:number,offset=0):T|undefined{return items.length?items[((Math.floor(now/period)+offset)%items.length+items.length)%items.length]:undefined}
export function wallView(width:number,height:number,count:number,slot:number):{x:number;width:number;height:number}{return Number.isInteger(slot)&&slot>=1&&slot<=count?{x:(slot-1)*width/count,width:width/count,height}:{x:0,width,height}}
export type SpectrumStyle='bars'|'wave'|'mirror';
export type ScenePreset=Omit<SceneContent,'programPresets'>;
export function presetFor(c:SceneContent,id?:string|null):SceneContent {return id&&c.programPresets?.[id]?{...c,...c.programPresets[id],programPresets:c.programPresets}:c}
export function presenterOffset(now:number){return 250*Math.sin(now/30000*Math.PI*2)}
export function mediaBlend<T>(items:T[],now:number,period:number,offset=0){const current=mediaAt(items,now,period,offset),previous=mediaAt(items,now-period,period,offset);return {current,previous,alpha:items.length<2?1:clamp((now%period)/650,0,1)}}
