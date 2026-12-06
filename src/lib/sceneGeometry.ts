export type Orientation='horizontal'|'vertical';
export type SceneColors={gradient?:boolean;gradientStart?:string;gradientEnd?:string;gradientAngle?:number};
export const sceneAspect=(orientation:Orientation)=>orientation==='vertical'?'9/16':'16/9';
export function sceneDimensions(orientation:Orientation,count:number){const n=Math.max(1,Math.trunc(count)||1);return orientation==='vertical'?{width:1080*n,height:1920}:{width:1920*n,height:1080};}
const hex=(v:unknown,f:string)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:f;
export function sceneGradientSlice(content:SceneColors,_orientation:Orientation,count:number,index:number){
 const n=Math.max(1,Math.trunc(count)||1),p=n===1?0:Math.max(0,Math.min(n-1,index))/(n-1)*100;
 const a=Number(content.gradientAngle),angle=Number.isFinite(a)?((a%360)+360)%360:90;
 // Never mix the CSS background shorthand with longhands. React only updates changed properties;
 // assigning a new shorthand resets size and position even if React did not change them.
 return {backgroundColor:'#000',backgroundImage:content.gradient===false?'none':`linear-gradient(${angle}deg, ${hex(content.gradientStart,'#0A2540')} 0%, ${hex(content.gradientEnd,'#1E3A8A')} 100%)`,backgroundSize:`${n*100}% 100%`,backgroundPosition:`${p}% 0%`,backgroundRepeat:'no-repeat'};
}
