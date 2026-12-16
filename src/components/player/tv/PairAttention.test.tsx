import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import PairOfficialChat from "./PairOfficialChat";

const radio = "00000000-0000-4000-8000-000000000001";
const calls = vi.hoisted(()=>({ insert:vi.fn(), seen:vi.fn(), event:vi.fn() }));
vi.mock("@/hooks/usePlayerAuth",()=>({usePlayerAuth:()=>({user:{id:"account"},loading:false})}));
vi.mock("@/integrations/supabase/playerClient",()=>({
  playerSupabase:{
    channel:()=>({
      on:(_:string,__:unknown,fn:typeof calls.event)=>{
        calls.event=fn;
        return {subscribe:()=>({})};
      },
    }),
    removeChannel:vi.fn(),
    from:(table:string)=>{
      const q={
        select:()=>q,eq:()=>q,or:()=>q,update:()=>q,
        maybeSingle:async()=>({data:{id:"me"}}),
        limit:async()=>({data:["Alice","Beto"].map(id=>({
          id,requester_id:"me",recipient_id:id,recipient_name:id,status:"accepted"
        }))}),
        insert:calls.insert,in:calls.seen,
        data:table==="nexo_listener_nudges"?[]:null
      };
      return q;
    }
  }
}));

it("anima só o remetente até a leitura e envia ao amigo selecionado",async()=>{
  calls.insert.mockResolvedValue({error:null});
  calls.seen.mockResolvedValue({error:null});
  const view=render(<PairOfficialChat radioId={radio} mobile friendsOnly/>);
  const alice=(await screen.findByText("Alice")).closest("button")!;
  const beto=screen.getByText("Beto").closest("button")!;
  const notify=(from:string,station=radio)=>calls.event({new:{
    id:from+"-event",recipient_id:"me",sender_id:from,radio_user_id:station,kind:"shake",seen:false
  }});
  act(()=>{notify("Alice");notify("Beto","other")});
  expect(alice.querySelector('[data-attention="true"]')).toBeTruthy();
  expect(beto.querySelector('[data-attention="true"]')).toBeNull();
  fireEvent.click(alice);
  await waitFor(()=>expect(alice.querySelector('[data-attention="true"]')).toBeNull());
  expect(calls.seen).toHaveBeenCalledWith("id",["Alice-event"]);
  fireEvent.click(beto);
  fireEvent.click(screen.getByText("Chamar atenção"));
  expect(calls.insert).toHaveBeenCalledWith({radio_user_id:radio,sender_id:"me",recipient_id:"Beto",kind:"shake"});
  view.unmount();
});
