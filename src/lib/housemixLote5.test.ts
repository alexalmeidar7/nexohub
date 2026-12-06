import {describe,it,expect} from 'vitest';
import {currentCommercialRows} from '../components/player/tv/commercialPreviewState';
import {sceneGradientSlice} from './sceneGeometry';
import {finishedVotes,activeVote} from './interactionHistory';
describe('House Mix lote 5',()=>{
 it('does not throw for unassigned radio, null state and no state',()=>{expect(currentCommercialRows(null,undefined)).toEqual([]);expect(currentCommercialRows(null,null)).toEqual([]);expect(currentCommercialRows(undefined,undefined)).toEqual([]);expect(currentCommercialRows({id:'x',rows:[1],at:1},'x',2)).toEqual([1]);expect(currentCommercialRows({id:'x',rows:[1],at:1},'y',2)).toEqual([]);});
 it('does not reset background size or position when changing gradient colors',()=>{const before=sceneGradientSlice({gradientStart:'#000000',gradientEnd:'#FFFFFF'},'horizontal',4,2);const after=sceneGradientSlice({gradientStart:'#123456',gradientEnd:'#FF0000'},'horizontal',4,2);expect(before.backgroundSize).toBe('400% 100%');expect(before.backgroundPosition).toBe(after.backgroundPosition);expect(after.backgroundImage).not.toBe(before.backgroundImage);expect(after).not.toHaveProperty('background');});
 it('uses the same geometry with portrait displays',()=>{expect(sceneGradientSlice({gradientAngle:135},'vertical',4,3)).toMatchObject({backgroundSize:'400% 100%',backgroundPosition:'100% 0%'});});
 it('separates live from finished and caps at 30',()=>{const old=Array.from({length:35},(_,i)=>({id:String(i),date:'2026-12-05',start:'10:00',end:'11:00'}));const live={id:'live',date:'2026-12-06',start:'10:00',end:'12:00'},future={id:'future',date:'2026-12-06',start:'14:00',end:'15:00'};expect(finishedVotes([...old,live,future],'2026-12-06','11:00')).toHaveLength(30);expect(activeVote([...old,live,future],'2026-12-06','11:00')?.id).toBe('live');});
});
