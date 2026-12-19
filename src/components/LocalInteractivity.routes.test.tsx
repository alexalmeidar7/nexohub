import {fireEvent,render,waitFor} from "@testing-library/react";
import {describe,expect,it,vi} from "vitest";
import LocalInteractivity,{type ActivityKind,type InteractivityRequest} from "./LocalInteractivity";
import {resolveHmoEntry} from "@/lib/hmoEntry";

describe("rotas locais de atividades",()=>{
  it.each<[string,ActivityKind]>([["enquete","poll"],["batalha","battle"],["quiz","quiz"]])(
    "reusa o painel com filtro e gravação de %s",async(page,kind)=>{
      const location={protocol:"https:",pathname:"/",search:"?page="+page};
      expect(resolveHmoEntry(location,true)?.tab).toBe(kind);
      expect(resolveHmoEntry({...location,search:location.search+"&hmo=online"},true)).toBeNull();
      const request=vi.fn<InteractivityRequest>(async(method,path)=>{
        if(path==="/head")return {cursor:"0"};
        if(method==="GET")return {rows:[],next:null};
        return {id:"local",version:1};
      });
      const screen=render(<LocalInteractivity kind={kind} request={request} role="owner"/>);
      try{
        await waitFor(()=>expect(request).toHaveBeenCalledWith("GET","/activities?kind="+kind));
        expect(request).not.toHaveBeenCalledWith("GET","/chat");
        fireEvent.change(screen.getByLabelText("Título"),{target:{value:"Atividade local"}});
        fireEvent.change(screen.getByLabelText("Opção 1"),{target:{value:"A"}});
        fireEvent.change(screen.getByLabelText("Opção 2"),{target:{value:"B"}});
        fireEvent.click(screen.getByText("Salvar rascunho"));
        await waitFor(()=>expect(request).toHaveBeenCalledWith("PUT",expect.stringMatching(/^\/activities\//),
          expect.objectContaining({kind,title:"Atividade local",answer:kind==="quiz"?0:null})));
      }finally{screen.unmount();}
    });
});
