export function pair19QrCode(value:string,slug:string):string {
 const raw=value.trim();if(/^\d{4}$/.test(raw))return raw;
 try{const url=new URL(raw);if(url.origin!=="https://housemix.nexobrasil.net"&&url.origin!==window.location.origin)return "";if(!["https:","http:"].includes(url.protocol))return "";if(![`/${slug.toLowerCase()}/pair`,`/${slug.toLowerCase()}/mobile`].includes(url.pathname.replace(/\/$/,"").toLowerCase()))return "";const code=url.searchParams.get("pairCode")||url.searchParams.get("code")||"";return /^\d{4}$/.test(code)?code:"";}catch{return "";}
}
export function pair19VolumeSupported():boolean {try{const audio=document.createElement("audio");audio.volume=.37;return Math.abs(audio.volume-.37)<.01;}catch{return false;}}
export function pair19DialValue(x:number,y:number,rect:{left:number;top:number;width:number;height:number}):number{const dx=x-rect.left-rect.width/2,dy=y-rect.top-rect.height/2;const angle=(Math.atan2(dy,dx)*180/Math.PI+360)%360;const offset=(angle-135+360)%360;return offset<=270?offset/270:offset<315?1:0;}
export function pair19AdAfter(index:number):boolean{return (index+1)%8===0;}
export function pair19PresenterCategory(row:{categoria?:string;cargo?:string}):boolean{const category=(row.categoria||"").trim().toLowerCase();if(category)return /^apresentador(a)?$/.test(category);return /^(apresentadora?|locutora?|dj)(?:\s*[/&-]\s*(apresentadora?|locutora?|dj))*$/i.test((row.cargo||"").trim());}
