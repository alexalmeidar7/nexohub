// NativeSmartAudio.kt: RMS leveler, asymmetric gain envelope and sample-peak protection.
// This is sample peak, not a true-peak/EBU loudness meter.
class NexoSmartAudio extends AudioWorkletProcessor {
 constructor(){super();this.power=0;this.gain=1;this.limiter=1;this.previous=1;this.initialized=false;this.bypass=false;this.muted=false;this.port.onmessage=({data})=>{if(data?.type==="bypass"){this.bypass=!!data.value;this.muted=!!data.muted;}if(data?.type==="reset"){this.power=0;this.gain=1;this.limiter=1;this.previous=1;this.initialized=false;}};}
 process(inputs,outputs){
  const input=inputs[0],output=outputs[0];if(!output?.length)return true;
  if(this.muted||!input?.length||!input[0]?.length){for(const channel of output)channel.fill(0);return true;}
  const n=input[0].length,dt=Math.max(.001,Math.min(.1,n/sampleRate));let sum=0,peak=0;
  for(const channel of input)for(let i=0;i<n;i++){const v=channel[i]||0;sum+=v*v;peak=Math.max(peak,Math.abs(v));}
  const ms=sum/(n*input.length),active=ms>=.0001,ceiling=.7943282347;
  if(active&&!this.bypass){if(!this.initialized){this.power=ms;this.initialized=true;}else this.power+=(ms-this.power)*(1-Math.exp(-dt/(ms>this.power ? .35 : 2.5)));
   const desired=Math.min(4,Math.max(.25,.126/Math.sqrt(this.power)));this.gain+=(desired-this.gain)*(1-Math.exp(-dt/(desired<this.gain ? .12 : 1.5)));}
  const safe=peak>0?Math.min(1,ceiling/(peak*this.gain)):1;
  this.limiter=safe<this.limiter?safe:Math.min(safe,this.limiter+(1-this.limiter)*(1-Math.exp(-dt/.25)));
  const cap=peak>0?ceiling/peak:4;
  const bound=active?cap:Math.min(1,cap);
  const target=this.bypass?1:Math.min(this.gain*this.limiter,bound),from=this.bypass?1:Math.min(this.previous,bound);
  for(let c=0;c<output.length;c++){const src=input[Math.min(c,input.length-1)],dest=output[c];for(let i=0;i<dest.length;i++)dest[i]=(src[i]||0)*(from+(target-from)*(i+1)/dest.length);}
  this.previous=target;return true;
 }
}
registerProcessor("nexo-smart-audio-r09",NexoSmartAudio);
