import {expect,it} from "vitest";
import {mobileLivePlaylist} from "./mobileLivePlaylist";

const live="#EXTM3U\n#EXT-X-TARGETDURATION:26\n"+[2.7,3.12,2.9].map((n,i)=>"#EXTINF:"+n+",\n"+i+".ts\n").join("");
it("corrige a duração excessiva sem mudar os segmentos",()=>{
  expect(mobileLivePlaylist(live)).toBe(live.replace(":26",":4"));
});
it("preserva VOD, listas normais, LL-HLS e segmentos longos",()=>{
  for(const body of [live+"#EXT-X-ENDLIST",live.replace(":26",":5"),live+"#EXT-X-PART:DURATION=1",live+"#EXTINF:25.9,\n4.ts"]){
    expect(mobileLivePlaylist(body)).toBe(body);
  }
});
