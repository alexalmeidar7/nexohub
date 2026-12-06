import type { Plugin } from "vite";
// Only the newsroom site explicitly identified in the report. No generic proxy.
const allowed = new Set(["www.maisgoias.com.br", "maisgoias.com.br", "portal6.com.br", "www.portal6.com.br"]);
const limit = 20 * 1024 * 1024;
export function roteiroImagePlugin(): Plugin {
  return { name: "housemix-roteiro-image", apply: "serve", configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith("/api/roteiro-image?")) return next();
      try {
        if(req.method!=="GET") {res.statusCode=405;res.end();return;}
        // Do not expose this dev proxy to arbitrary LAN clients or external origins.
        const ip=req.socket.remoteAddress||"";
        if(!["127.0.0.1","::1","::ffff:127.0.0.1"].includes(ip))throw new Error("Acesso local somente");
        const origin=req.headers.origin;
        if(origin && !["http://localhost:8080","http://127.0.0.1:8080"].includes(origin))throw new Error("Origem não permitida");
        const url=new URL(new URL(req.url,"http://localhost").searchParams.get("url")||"");
        if(url.protocol!=="https:"||url.port||url.username||url.password||!allowed.has(url.hostname))throw new Error("Site não autorizado");
        const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(9000),headers:{Accept:"image/webp,image/png,image/jpeg",Referer:url.origin+"/"}});
        const type=response.headers.get("content-type")?.split(";")[0]||"";
        if(!response.ok||!/^image\/(webp|png|jpeg)$/.test(type)||Number(response.headers.get("content-length"))>limit||!response.body)throw new Error("Imagem indisponível");
        const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
        try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Error("Imagem muito grande");}chunks.push(value);}} finally{reader.releaseLock();}
        res.setHeader("Content-Type",type);res.setHeader("Cache-Control","private, max-age=300");res.setHeader("X-Content-Type-Options","nosniff");res.end(Buffer.concat(chunks));
      } catch {res.statusCode=422;res.setHeader("Content-Type","text/plain; charset=utf-8");res.end("Não foi possível obter a imagem neste servidor.");}
    });
  }};
}
