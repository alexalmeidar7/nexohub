import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {PairFriends} from "./PairSocialVisual";

const account=vi.hoisted(()=>({
  user:{id:"one",is_anonymous:false,user_metadata:{nexo_mobile_presenter_contacts:{other:["other-id"]} as Record<string,string[]>}},
  update:vi.fn()
}));
vi.mock("@/hooks/usePlayerAuth",()=>({usePlayerAuth:()=>({user:account.user})}));
vi.mock("@/integrations/supabase/playerClient",()=>({playerSupabase:{
  functions:{invoke:async()=>({data:{userId:"radio",apresentadores:[
    {id:"a",nome:"Ana",cargo:"Apresentadora"},
    {id:"b",nome:"Bia",categoria:"Convidado",cargo:"Locutora"}
  ]}})},
  auth:{getUser:async()=>({data:{user:account.user}}),updateUser:account.update}
}}));

it("confirma inclusão, reabertura e remoção na conta, preservando outras emissoras",async()=>{
  account.update.mockImplementation(async({data})=>{
    account.user={...account.user,user_metadata:data};
    return {data:{user:account.user}};
  });
  const view=()=>render(<PairFriends open preview={false} slug="station" radioId="radio" onCount={()=>{}} onClose={()=>{}}/>);
  const panel=view();
  fireEvent.click(await screen.findByLabelText("Adicionar Ana"));
  await screen.findByText("Meus apresentadores");
  expect(screen.queryByText("Bia")).toBeNull();
  panel.unmount();
  const reopened=view();
  await screen.findByText("Meus apresentadores");
  fireEvent.click(screen.getAllByLabelText("Remover Ana")[0]);
  await waitFor(()=>expect(screen.queryByText("Meus apresentadores")).toBeNull());
  expect(account.user.user_metadata.nexo_mobile_presenter_contacts).toEqual({other:["other-id"],radio:[]});
  expect(account.update).toHaveBeenCalledTimes(2);
  reopened.unmount();
});
