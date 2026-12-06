// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { Blob as NodeBlob } from "node:buffer";

const { upload, invoke, getPublicUrl }=vi.hoisted(()=>({upload:vi.fn(),invoke:vi.fn(),getPublicUrl:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{storage:{from:()=>({upload,getPublicUrl})},functions:{invoke}}}));
import { hasPngSignature, isPngRoteiroUrl, isPreparedRoteiroImage, prepareRoteiroImage } from "./roteiroPng";

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0vQAAAAASUVORK5CYII=","base64");
const publicUrl="https://assets.example.test/apoio/test/converted.png";
const request=vi.fn();
const bitmap=vi.fn();
// Use explicit binary fixtures instead of relying on jsdom Blob/Fetch implementations.
const response=(bytes:Uint8Array,type:string)=>({
  ok:true, headers:{get:(name:string)=>name.toLowerCase()==="content-type"?type:null},
  body:{getReader:()=>{let sent=false;return {read:async()=>{if(sent)return {done:true};sent=true;return {done:false,value:bytes};},cancel:async()=>{},releaseLock:()=>{}};}},
  blob:async()=>new NodeBlob([new Uint8Array(bytes)],{type}),
});
const pngResponse=()=>response(new Uint8Array(png),"image/png");
const sourceResponse=()=>response(new Uint8Array([82,73,70,70,0,0,0,0,87,69,66,80]),"image/webp");

beforeEach(()=>{
  request.mockReset();upload.mockReset();invoke.mockReset();getPublicUrl.mockReset();bitmap.mockReset();
  upload.mockResolvedValue({error:null});getPublicUrl.mockReturnValue({data:{publicUrl}});invoke.mockResolvedValue({data:null,error:new Error("Servidor indisponível")});
  bitmap.mockResolvedValue({width:1,height:1,close:vi.fn()});
  vi.stubGlobal("fetch",request);
  // Reproduce the legacy jsdom API from the Windows failure.
  vi.stubGlobal("AbortSignal", {});
  vi.stubGlobal("createImageBitmap",bitmap);
  vi.stubGlobal("crypto",webcrypto);
  // Keep the real window/document used by the project's shared test setup.
  vi.stubGlobal("Blob",NodeBlob);
  vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
  vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockImplementation((()=>({drawImage:vi.fn()})) as any);
  vi.spyOn(HTMLCanvasElement.prototype,"toBlob").mockImplementation((cb)=>cb(new Blob([new Uint8Array(png)],{type:"image/png"})));
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

describe("conversão automática de imagens do roteiro",()=>{
  it("não aceita WebP disfarçado de PNG",()=>{
    expect(hasPngSignature(new Uint8Array(png))).toBe(true);
    expect(hasPngSignature(new Uint8Array([82,73,70,70,0,0,0,0,87,69,66,80]))).toBe(false);
    expect(isPngRoteiroUrl("https://example.test/a.webp?file=a.png")).toBe(false); // extensão textual não comprova formato
    expect(isPreparedRoteiroImage("https://example.test/a.webp?file=a.png","owner-a")).toBe(false);
  });
  it("publica PNG e valida o arquivo final; duas chamadas compartilham a mesma conversão",async()=>{
    const source="https://example.test/story.webp";
    request.mockImplementation(async(url:string)=>url===publicUrl?pngResponse():sourceResponse());
    const [a,b]=await Promise.all([prepareRoteiroImage(source,"owner-b","station"),prepareRoteiroImage(source,"owner-b","station")]);
    expect(a).toBe(publicUrl);expect(b).toBe(publicUrl);expect(upload).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1].signal.aborted).toBe(false);
    const [path,blob,options]=upload.mock.calls[0];
    expect(path).toMatch(/^owner-b\/roteiro-temp\/[a-f0-9]{64}\.png$/);
    expect(options).toEqual({contentType:"image/png",upsert:false});
    expect(hasPngSignature(new Uint8Array(await blob.arrayBuffer()))).toBe(true);
    expect(isPreparedRoteiroImage(a,"owner-b")).toBe(true);
    expect(isPreparedRoteiroImage(source,"owner-b")).toBe(false);
  });
  it("usa alternativa de servidor se o domínio recusar a leitura direta",async()=>{
    const source="https://portal6.com.br/story.jpg";
    request.mockImplementation(async(url:string)=>{if(url===publicUrl)return pngResponse();throw new Error("CORS");});
    invoke.mockResolvedValue({data:await sourceResponse().blob(),error:null});
    expect(await prepareRoteiroImage(source,"owner-c","station")).toBe(publicUrl);
    expect(invoke).toHaveBeenCalledWith("roteiro-image",{body:{url:source}});
  });
  it("usa o proxy local quando a leitura direta falha, sem acionar o servidor remoto",async()=>{
    const source="https://portal6.com.br/local.webp";
    request.mockImplementation(async(url:string)=>{
      if(url===publicUrl)return pngResponse();
      if(url.startsWith("/api/roteiro-image?"))return sourceResponse();
      throw new Error("CORS");
    });
    if (!import.meta.env.DEV) {
      invoke.mockResolvedValue({data:await sourceResponse().blob(),error:null});
      expect(await prepareRoteiroImage(source,"owner-local","station")).toBe(publicUrl);
      expect(invoke).toHaveBeenCalledTimes(1);
    } else {
      expect(await prepareRoteiroImage(source,"owner-local","station")).toBe(publicUrl);
      expect(invoke).not.toHaveBeenCalled();
    }
  });
  it("não retorna URL original quando todas as rotas falham",async()=>{
    const source="https://example.test/unavailable.webp";
    request.mockRejectedValue(new Error("Sem acesso"));
    await expect(prepareRoteiroImage(source,"owner-d","station")).rejects.toThrow();
    expect(upload).not.toHaveBeenCalled();
    expect(isPreparedRoteiroImage(source,"owner-d")).toBe(false);
  });
  it("mantém PNG existente verificado sem duplicar upload",async()=>{
    const source="https://example.test/existing.png";
    request.mockImplementation(async()=>pngResponse());
    expect(await prepareRoteiroImage(source,"owner-e","station")).toBe(source);
    expect(upload).not.toHaveBeenCalled();
  });
});
