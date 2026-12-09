import {expect,it} from "vitest";
import {acceptGatewayMusic,gatewayMusicPath} from "./houseMixGateway";
const owner="aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const v={slug:"synthetic",userId:owner,epoch:"1",plan:"A",cursor:"8",available:true,musicData:{titulo:"Track",artista:"Artist",capa:"",duracao:180,horario:""},musicStartTime:Date.now(),serverSentAt:Date.now()};
it("enforces explicit station identity and monotonic gateway authority",()=>{
 const first=acceptGatewayMusic(v,"synthetic",owner);
 expect(()=>acceptGatewayMusic({...v,cursor:"7"},"synthetic",owner,first)).toThrow();
 expect(()=>acceptGatewayMusic({...v,plan:"B"},"synthetic",owner,first)).toThrow();
 expect(()=>acceptGatewayMusic(v,"other",owner)).toThrow();
 expect(acceptGatewayMusic({...v,epoch:"2",plan:"B",cursor:"0"},"synthetic",owner,first).epoch).toBe("2");
 expect(()=>gatewayMusicPath("../admin","music")).toThrow();
 expect(gatewayMusicPath("synthetic","events")).toBe("/housemix-gateway/v1/stations/synthetic/events");
});
