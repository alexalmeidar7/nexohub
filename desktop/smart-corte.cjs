"use strict";
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const MAX_BYTES = 150 * 1024 * 1024;
function validate(request) {
  const u = new URL(request.url);
  const id = u.hostname === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v");
  if (u.protocol !== "https:" || u.username || u.password || u.port ||
      !["youtube.com","www.youtube.com","m.youtube.com","youtu.be"].includes(u.hostname) ||
      (u.hostname !== "youtu.be" && u.pathname !== "/watch") || !/^[\w-]{11}$/.test(id || "")) throw Error("Link do YouTube inválido.");
  const { start, end } = request;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > 86400 || end-start > 600) throw Error("Intervalo inválido (máximo de 10 minutos).");
  return { url: "https://www.youtube.com/watch?v="+id, start, end, id };
}
function run(command,args,cwd,onLine=()=>{}) {
  return new Promise((resolve,reject)=>{
    const p=spawn(command,args,{cwd,windowsHide:true,shell:false,stdio:["ignore","pipe","pipe"]});
    let err="", timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;p.kill();},30*60*1000);
    function readLines(stream, onChunk) {
      let buffer="";
      stream.on("data",b=>{const value=b.toString();onChunk(value);buffer+=value;
        const lines=buffer.split(/[\r\n]+/);buffer=lines.pop()||"";for(const line of lines)onLine(line);
        if(buffer.length>16000)buffer=buffer.slice(-16000);
      });
    }
    readLines(p.stdout,()=>{});
    readLines(p.stderr,value=>{err=(err+value).slice(-2000);});
    p.once("error",e=>{clearTimeout(timer);reject(Error(e.code==="ENOENT"?"Instale "+command+" no computador e reinicie o HMD.":e.message));});
    p.once("close",code=>{clearTimeout(timer);if(code===0&&!timedOut)resolve();else reject(Error(timedOut?"Tempo limite atingido.":command+" falhou: "+err));});
  });
}
let busy=false;
async function cutVideo(request,progress=()=>{}) {
  const {url,start,end,id}=validate(request);
  if(busy) throw Error("Já existe um corte em andamento.");
  busy=true;
  let dir;
  try {
    dir=await fs.mkdtemp(path.join(os.tmpdir(),"housemix-cut-"));
    const partial=path.join(dir,"partial.mp4"), full=path.join(dir,"full.mp4"), output=path.join(dir,"cut.mp4");
    const common=["--newline","--progress","--ignore-config","--no-playlist","--js-runtimes","deno","-f","bv*[height<=1080]+ba/b[height<=1080]","--merge-output-format","mp4","--max-filesize","2G"];
    const downloadProgress=phase=>line=>{const m=/\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line);if(m)progress(phase+"|progress:"+m[1]);};
    progress("Baixando trecho…");
    let source=partial, offset=0;
    try {
      await run("yt-dlp",[...common,"--download-sections","*"+start+"-"+end,"--force-keyframes-at-cuts","-o",partial,"--",url],dir,downloadProgress("Baixando trecho…"));
      if(!(await fs.stat(partial)).size)throw Error("Trecho vazio");
    } catch {
      progress("Baixando vídeo completo para recortar…");
      await run("yt-dlp",[...common,"-o",full,"--",url],dir,downloadProgress("Baixando vídeo completo para recortar…"));
      source=full;offset=start;
    }
    progress("Convertendo para MP4…");
    await run("ffmpeg",["-nostdin","-v","error","-progress","pipe:1","-nostats","-y","-ss",String(offset),"-i",source,"-t",String(end-start),"-map","0:v:0","-map","0:a:0","-c:v","libx264","-preset","fast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart",output],dir,line=>{const m=/^out_time_us=(\d+)$/.exec(line);if(m)progress("Convertendo para MP4…|progress:"+Math.min(99,Number(m[1])/1000000/(end-start)*100));});
    const stat=await fs.stat(output);
    if(!stat.size||stat.size>MAX_BYTES)throw Error("Corte vazio ou acima de 150 MB. Selecione um trecho menor.");
    progress("Importando para timeline…");
    return {name:id+"-"+start+"-"+end+".mp4",bytes:new Uint8Array(await fs.readFile(output))};
  } finally {try{if(dir)await fs.rm(dir,{recursive:true,force:true});}finally{busy=false;}}
}
async function listLiveVideos(raw) {
  const u = new URL(raw);
  if (u.protocol !== "https:" || u.username || u.password || u.port || !["youtube.com","www.youtube.com","m.youtube.com"].includes(u.hostname)) throw Error("Canal inválido.");
  const channel = u.pathname.replace(/\/(streams|live|videos)\/?$/, "").replace(/\/$/, "");
  if (!/^\/(?:@[\w.%-]+|channel\/[\w-]+|c\/[\w.%-]+|user\/[\w.%-]+)$/.test(channel)) throw Error("Informe o link do canal.");
  const entries=[];
  await run("yt-dlp", ["--ignore-config","--flat-playlist","--playlist-end","10","--no-warnings","--print","%(id)s\t%(title)s","--","https://www.youtube.com"+channel+"/streams"], os.tmpdir(), line=>{
    const [id,...title]=line.split("\t");
    if (/^[\w-]{11}$/.test(id) && title.length && entries.length<10) entries.push({id,title:title.join("\t")});
  });
  return entries;
}
module.exports={validate,cutVideo,listLiveVideos};
