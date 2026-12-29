import {expect,it,vi} from "vitest";
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
import {audienceWarning,localVotes} from "@/lib/reportsData";
it("votos da rádio, por período, com os votos guardados",async()=>{
  const row=(id:string,day:string,extra={})=>({id,title:"Qual?",day,start:"08:00:00",finish:"09:00:00",options:["A","B",null,""],totals:[3,1,null,null],counts:null,answer:null,...extra});
  const request=vi.fn(async(_op:string,value:any)=>value.after?{rows:[row("2","2026-12-20")],next:null}:{rows:[row("1","2026-11-01")],next:"1"}) as any;
  expect(await localVotes(request,{p_kind:"poll",p_start:"2026-12-01",p_end:"2026-12-31"})).toEqual([{id:"2",title:"Qual?",date:"2026-12-20",start:"08:00",end:"09:00",choices:[{label:"A",votes:3},{label:"B",votes:1}]}]);
});
it("diz qual servidor não informou",()=>{
  const now=(a:number,v:number)=>({at:"",program:"",audio:1,video:null,sources:{audio:{found:1,answered:a},video:{found:1,answered:v}}});
  expect(audienceWarning(now(1,1))).toBe("");expect(audienceWarning(now(1,0))).toContain("do vídeo não informou");expect(audienceWarning(now(0,0))).toContain("do áudio e do vídeo");
});
