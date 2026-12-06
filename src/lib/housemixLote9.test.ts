import {describe,it,expect} from 'vitest';
import {presetFor,presenterOffset,mediaBlend,placements} from './sceneLayers';
describe('Lote 09 cenas',()=>{
it('preserva padrão e alterna preset somente do programa correto',()=>{const c={gradientStart:'#123456',programPresets:{p1:{gradientStart:'#654321',artist:true}}};expect(presetFor(c,'p1').gradientStart).toBe('#654321');expect(presetFor(c,'p2').gradientStart).toBe('#123456');expect(presetFor(c,null)).toBe(c)});
it('movimento suave com amplitude total de 500 pixels',()=>{expect(presenterOffset(7500)).toBeCloseTo(250);expect(presenterOffset(22500)).toBeCloseTo(-250);expect(presenterOffset(30000)).toBeCloseTo(0)});
it('troca a cada 6 s e mistura as imagens',()=>{expect(mediaBlend(['a','b'],5999,6000).current).toBe('a');expect(mediaBlend(['a','b'],6000,6000)).toEqual({current:'b',previous:'a',alpha:0});expect(mediaBlend(['a','b'],6650,6000).alpha).toBe(1);expect(mediaBlend(['a'],6000,6000).alpha).toBe(1)});
it('preserva posições anteriores',()=>expect(placements({placements:{artist:[{x:10,y:30,scale:150}]}},'artist')[0]).toEqual({x:10,y:30,scale:150}));
});
