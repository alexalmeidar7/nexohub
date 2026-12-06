import {describe,it,expect} from 'vitest';
import {flatLogoMask} from '@/services/logoMask';
import {sceneGradientSlice} from './sceneGradient';
import {mergeCuriosityRows} from './mergeCuriosity';
import {discoveryUrls,discoveredCount} from '../../supabase/functions/_shared/audience-discovery';
describe('House Mix lote 3',()=>{
 it('preserves dark lettering as solid white and enclosed white holes as transparent',()=>{const w=7,h=7,p=new Uint8ClampedArray(w*h*4).fill(255);for(let y=1;y<6;y++)for(let x=1;x<6;x++){if(x===3&&y===3)continue;const i=(y*w+x)*4;p[i]=p[i+1]=p[i+2]=0;}const r=flatLogoMask(p,w,h,'solid');expect([...r.slice(0,4)]).toEqual([255,255,255,0]);expect(r[(w+1)*4+3]).toBe(255);expect(r[(3*w+3)*4+3]).toBe(0);});
 it('preserves transparent pixels and whitened foreground',()=>{const p=new Uint8ClampedArray(3*3*4);p.set([20,30,40,255],16);const r=flatLogoMask(p,3,3,'detail');expect([...r.slice(16,20)]).toEqual([255,255,255,255]);expect(r[3]).toBe(0);});
 it('makes one continuous gradient across three screens',()=>{const c={gradient:true,gradientStart:'#FF0000',gradientEnd:'#0000FF',gradientAngle:90};const a=[0,1,2].map(i=>sceneGradientSlice(c,'horizontal',3,i));expect(a.map(v=>v.backgroundPosition)).toEqual(['0% 0%','50% 0%','100% 0%']);expect(a.every(v=>v.backgroundSize==='300% 100%'&&v.background===a[0].background)).toBe(true);expect(sceneGradientSlice(c,'vertical',3,2).backgroundPosition).toBe('0% 100%');});
 it('merges acknowledged imports without duplicate keys or erasing filled curiosities',()=>{const a={id:'1',artista:'João',musica:'Céu',curiosidade:'Texto'};const b={id:'2',artista:'JOAO',musica:'CEU',curiosidade:''};expect(mergeCuriosityRows([a],[b],true)).toEqual([a]);});
 it('restricts discovery and matches mount instead of using arbitrary viewer count',()=>{expect(discoveryUrls('https://localhost/stream')).toEqual([]);const u='https://8014.brasilstream.com.br/live';const endpoint=discoveryUrls(u)[0];const raw=JSON.stringify({icestats:{source:[{listenurl:u,listeners:0},{listenurl:'https://8014.brasilstream.com.br/other',listeners:50}]}});expect(discoveredCount(raw,endpoint,u,'audio')).toBe(0);expect(discoveredCount(raw,endpoint,u+'x','audio')).toBeNull();expect(discoveredCount('{"viewers":12}',endpoint,u,'video')).toBeNull();});
});
