/** Separate foreground from background by colour distance, not brightness polarity.
 * Preserve enclosed holes: pixels similar to the background are transparent even inside glyphs.
 */
export function flatLogoMask(input: Uint8ClampedArray, width:number,height:number, mode:'solid'|'detail') {
 const out=new Uint8ClampedArray(input);const bins=new Map<string,{n:number;r:number;g:number;b:number}>();let edge=0,opaque=0;
 const probe=(x:number,y:number)=>{const i=(y*width+x)*4;edge++;if(input[i+3]<220)return;opaque++;const [r,g,b]=[input[i],input[i+1],input[i+2]];const k=[r,g,b].map(v=>Math.round(v/24)).join(',');const v=bins.get(k)||{n:0,r:0,g:0,b:0};v.n++;v.r+=r;v.g+=g;v.b+=b;bins.set(k,v);};
 for(let x=0;x<width;x+=Math.max(1,Math.floor(width/200))){probe(x,0);probe(x,height-1);}
 for(let y=0;y<height;y+=Math.max(1,Math.floor(height/200))){probe(0,y);probe(width-1,y);}
 const best=[...bins.values()].sort((a,b)=>b.n-a.n)[0];const hasBackground=!!best&&opaque>edge*.7&&best.n>opaque*.55;
 const bg=hasBackground?[best.r/best.n,best.g/best.n,best.b/best.n]:[0,0,0];let visible=0,clear=0;
 for(let i=0;i<out.length;i+=4){let a=input[i+3];if(hasBackground){const d=Math.hypot(input[i]-bg[0],input[i+1]-bg[1],input[i+2]-bg[2]);const low=mode==='solid'?25:12,high=mode==='solid'?65:100;a=Math.round(a*Math.max(0,Math.min(1,(d-low)/(high-low))));}out[i]=out[i+1]=out[i+2]=255;out[i+3]=a;if(a>20)visible++;else clear++;}
 if(!visible||!clear)throw Error('Não foi possível separar a marca do fundo.');return out;
}
