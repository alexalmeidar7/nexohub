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
function run(command,args,cwd) {
  return new Promise((resolve,reject)=>{
    const p=spawn(command,args,{cwd,windowsHide:true,shell:false,stdio:["ignore","ignore","pipe"]});
    let err="", timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;p.kill();},30*60*1000);
    p.stderr.on("data",b=>{err=(err+b.toString()).slice(-2000);});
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
    const common=["--ignore-config","--no-playlist","--js-runtimes","deno","-f","bv*[height<=1080]+ba/b[height<=1080]","--merge-output-format","mp4","--max-filesize","2G"];
    progress("Baixando trecho…");
    let source=partial, offset=0;
    try {
      await run("yt-dlp",[...common,"--download-sections","*"+start+"-"+end,"--force-keyframes-at-cuts","-o",partial,"--",url],dir);
      if(!(await fs.stat(partial)).size)throw Error("Trecho vazio");
    } catch {
      progress("Baixando vídeo completo para recortar…");
      await run("yt-dlp",[...common,"-o",full,"--",url],dir);
      source=full;offset=start;
    }
    progress("Convertendo para MP4…");
    await run("ffmpeg",["-nostdin","-v","error","-y","-ss",String(offset),"-i",source,"-t",String(end-start),"-map","0:v:0","-map","0:a:0","-c:v","libx264","-preset","fast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart",output],dir);
    const stat=await fs.stat(output);
    if(!stat.size||stat.size>MAX_BYTES)throw Error("Corte vazio ou acima de 150 MB. Selecione um trecho menor.");
    return {name:id+"-"+start+"-"+end+".mp4",bytes:new Uint8Array(await fs.readFile(output))};
  } finally {try{if(dir)await fs.rm(dir,{recursive:true,force:true});}finally{busy=false;}}
}
module.exports={validate,cutVideo};
