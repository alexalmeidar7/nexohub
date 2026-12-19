import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {commercialPatch,commercialDisplay,commercialImageType,localCommercialHash} from '../commercial-data.mjs';
import {prepareInlineStationMedia} from '../station-media-plan.mjs';
import {createSmartDistribution} from '../smart-distribution.mjs';
const common={texto:'<p>Citação</p>',data_inicio:'2026-12-09',data_fim:'2026-12-31'};
test('citation accepts valid dates and station program UUIDs only',()=>{
 const id=randomUUID();assert.deepEqual(commercialPatch('citations',{...common,programa_ids:[id,id]}),{...common,programa_ids:[id],programa_id:id});
 for(const patch of [{data_inicio:'2026-02-30'},{data_fim:'2026-01-01'},{programa_ids:['other']},{tenant_id:id},{texto:''}])assert.equal(commercialPatch('citations',{...common,programa_ids:[],...patch}),null);
});
test('promotion preserves noneditable fields on projection and accepts bounded editable fields',()=>{
 const input={...common,nome:' Nome ',oferecimento:'',imagem_url:'',banner_l_url:''};
 assert.deepEqual(commercialPatch('promotions',input),{...common,nome:'Nome',oferecimento:'',imagem_url:null,banner_l_url:null});
 assert.equal(commercialPatch('promotions',{...input,user_id:randomUUID()}),null);
 const original={id:randomUUID(),user_id:randomUUID(),...input,botao_url:'https://example.invalid',programa_ids:[randomUUID()]};
 const display=commercialDisplay(original);assert.equal(display.botao_url,original.botao_url);assert.deepEqual(display.programa_ids,original.programa_ids);assert.equal('user_id' in display,false);
});
test('promotion media is content addressed, original rows remain intact',()=>{
 const value='data:image/png;base64,YQ==';const source={imagem_url:value,banner_l_url:value};const result=prepareInlineStationMedia([source]);
 assert.equal(result.objects.size,1);assert.equal(result.projected[0].imagem_url,result.projected[0].banner_l_url);assert.ok(localCommercialHash(result.projected[0].imagem_url));assert.equal(source.imagem_url,value);
});
test('upload rejects incorrect type and unsafe formats',()=>{
 const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);assert.equal(commercialImageType(png,'image/png'),'image/png');assert.equal(commercialImageType(png,'image/jpeg'),null);assert.equal(commercialImageType(Buffer.from('<svg>unsafe</svg>'),'image/svg+xml'),null);
});
test('commercial distribution isolates failed subscriptions and other stations',()=>{
 const dist=createSmartDistribution();let count=0;dist.subscribe('a','commercial','1',()=>{throw Error('broken')});dist.subscribe('a','commercial','2',()=>count++);dist.subscribe('b','commercial','3',()=>count+=100);dist.publish('a','commercial');assert.equal(count,1);
});
