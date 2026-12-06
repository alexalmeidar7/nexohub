import {describe,it,expect} from 'vitest';
import {placements,setQuantity,normalizePlacement,wallView,mediaAt} from './sceneLayers';
describe('cenários web — composição',()=>{
 it('mantém dados de cenas antigas',()=>expect(placements({artist:true},'artist')).toHaveLength(1));
 it('preserva posições existentes ao aumentar quantidade',()=>{const p={x:15,y:70,scale:150};expect(setQuantity({placements:{artist:[p]}},'artist',3)[0]).toEqual(p)});
 it('separa camadas',()=>expect(placements({placements:{artist:[{x:1,y:2,scale:50}]}},'sponsors')[0].x).toBe(50));
 it('limita valores e quantidade',()=>{expect(normalizePlacement({x:-3,y:200,scale:999})).toEqual({x:0,y:100,scale:300});expect(setQuantity({},'artist',999)).toHaveLength(12)});
 it('recorta segunda TV sem deslocar as camadas',()=>expect(wallView(5760,1080,3,2)).toEqual({x:1920,width:1920,height:1080}));
 it('recorta TVs verticais lado a lado',()=>expect(wallView(3240,1920,3,3)).toEqual({x:2160,width:1080,height:1920}));
 it('alternância sincronizada 10 segundos',()=>{expect(mediaAt(['a','b'],9999,10000)).toBe('a');expect(mediaAt(['a','b'],10000,10000)).toBe('b');expect(mediaAt([],10000,10000)).toBeUndefined()});
});
