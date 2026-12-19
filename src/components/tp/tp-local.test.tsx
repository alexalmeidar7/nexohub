import {act,fireEvent,render,waitFor,within} from "@testing-library/react";
import {describe,expect,it,vi} from "vitest";
import TpController from "./TpController";
import TpScreen from "./TpScreen";
import type {TpLocal} from "./tp-local";

describe("Teleprompter local",()=>{
  it("exibe o texto salvo e devolve o estado após um comando do controle",async()=>{
    type Listener=Parameters<TpLocal["subscribe"]>[0];
    type Event=Parameters<TpLocal["send"]>[0];
    const listeners=new Set<Listener>();
    const send=vi.fn(async(event:Event)=>{
      listeners.forEach(listener=>listener(event));
      return {cursor:"1"};
    });
    const local:TpLocal={
      send,
      subscribe(listener){listeners.add(listener);return ()=>{listeners.delete(listener);};},
      ensureActive:async()=>({}),
      active:async()=>({id:"tp",version:1,data:{ativo:true,texto_atual:"Texto de estúdio",is_html:false}}),
      scripts:async()=>[],script:async()=>"",save:async()=>{},
    };
    const onBack=()=>{};
    const controller=render(<TpController local={local} user={null} onBack={onBack}/>);
    const output=render(<TpScreen local={local} user={null} onBack={onBack}/>);
    try{
      await waitFor(()=>expect(within(output.container).getByText("Texto de estúdio")).toBeTruthy());
      await act(async()=>{fireEvent.click(within(controller.container).getAllByTitle("Inverter H")[0]);});
      await waitFor(()=>expect(send).toHaveBeenCalledWith(expect.objectContaining({
        event:"tp-state",payload:expect.objectContaining({flipH:true}),
      })));
    }finally{output.unmount();controller.unmount();}
    expect(listeners.size).toBe(0);
  });
});
