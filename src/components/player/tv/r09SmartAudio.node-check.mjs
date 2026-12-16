// Run with node --test, no browser or third-party dependency.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('./r09SmartAudio.worklet.js',import.meta.url),'utf8');
function create(){let Processor;runInNewContext(source,{AudioWorkletProcessor:class{constructor(){this.port={};}},sampleRate:48000,registerProcessor:(name,P)=>{assert.equal(name,'nexo-smart-audio-r09');Processor=P;}});return new Processor();}
function process(p,amp,count=1){let out;for(let j=0;j<count;j++){const data=Float32Array.from({length:128},(_,i)=>amp*Math.sin((j*128+i)*2*Math.PI*1000/48000));out=new Float32Array(128);assert.equal(p.process([[data]],[[out]]),true);}return Math.max(...out.map(Math.abs));}
test('loud peaks stay under -2 dBFS, including first block',()=>{const p=create();assert.ok(process(p,1)<=.794329);assert.ok(process(p,.99,300)<=.794329);});
test('normalizes quiet and loud material with slow asymmetric gain',()=>{const p=create();const quiet=process(p,.06,1800);assert.ok(quiet>.11&&quiet<.24,quiet);const loud=process(p,.8,1200);assert.ok(loud>.12&&loud<.31,loud);});
test('does not amplify silence or low-level noise; no burst on sudden peaks',()=>{const p=create();process(p,.05,2500);assert.ok(process(p,.001)<=.001001);assert.equal(process(p,0),0);assert.ok(process(p,1)<=.794329);});
test('explicit mute is silent; bypass and reset restore expected behavior',()=>{const p=create();p.port.onmessage({data:{type:'bypass',value:true,muted:true}});assert.equal(process(p,.5),0);p.port.onmessage({data:{type:'bypass',value:true,muted:false}});assert.ok(Math.abs(process(p,.5)-.5)<.001);p.port.onmessage({data:{type:'reset'}});p.port.onmessage({data:{type:'bypass',value:false,muted:false}});assert.ok(process(p,1)<=.794329);});
