import {stationChannels} from "./r30Channels";
import {landscape,matchedLyrics} from "./r30Media";
import {afterEach,expect,it,vi} from "vitest";
import {act,renderHook,render,screen,fireEvent,cleanup,waitFor} from "@testing-library/react";
import {MemoryRouter,useLocation} from "react-router-dom";
import {QueryClientProvider,QueryClient} from "@tanstack/react-query";
import {playlist,TopSelection,Ranking} from "./R30Social";
import {R30Home} from "./R30Home";
import {upcoming} from "./OttScheduleGrid";
import {useInvitation,useVideoTrackWindow} from "./useR30Motion";

const {from,rpc}=vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/playerSession",()=>({getPlayerSessionUserId:()=>"member"}));
vi.mock("@/integrations/supabase/playerClient",()=>({playerSupabase:{from,rpc}}));
vi.mock("@/lib/artistImageCache",()=>({getArtistImageSync:()=>null}));
afterEach(()=>{cleanup();vi.useRealTimers();vi.clearAllMocks()});

it("preserves the station playlist order and removes duplicates",()=>{
 const rows=Array.from({length:13},(_,i)=>({titulo:String(i),artista:"A",capa:""}));
 const top=playlist([rows[12],{...rows[12],artista:"a "},...rows]);
 expect(top).toHaveLength(10);expect(top[0].titulo).toBe("12");expect(top[1].titulo).toBe("0");
});
it("shows upcoming Brasília slots with date overrides and studio filtering",()=>{
 const slots=upcoming([
  {nome:"Agora",horario_inicio:"22:59"},
  {nome:"Outro",horario_inicio:"23:30",estudio:"B"},
  {nome:"Normal",horario_inicio:"23:30"},
  {nome:"Especial",horario_inicio:"23:30",variavel:true,data_variavel:"2026-12-14"},
  {nome:"Amanhã",horario_inicio:"00:01",dias_semana:["2"]},
  {nome:"Inativo",horario_inicio:"23:15",ativo:false}
 ],new Date("2026-12-15T01:59:00Z"),"A");
 expect(slots.slice(0,2).map(s=>s.program.nome)).toEqual(["Especial","Amanhã"]);
 expect(slots[0].label).toBe("23:30");
 expect(slots[1].label).toBe("ter · 00:01");
 expect(slots.length).toBeGreaterThan(6);
});
it("rotates the home every seven seconds and pauses during focus without guest queries",()=>{
 vi.useFakeTimers();
 const guest=vi.fn(),listen=vi.fn();
 render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><R30Home enabled program="Programa" inCatalog={false} catalog={vi.fn()} listen={listen} guest={guest}/></QueryClientProvider></MemoryRouter>);
 const region=screen.getByRole("region");
 act(()=>vi.advanceTimersByTime(7000));
 expect(region.dataset.index).toBe("1");
 const live=screen.getByText("Programa").closest("button")!;
 fireEvent.focus(live);act(()=>vi.advanceTimersByTime(8000));
 expect(region.dataset.index).toBe("0");fireEvent.click(live);expect(listen).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByText("Sua playlist de músicas"));expect(guest).toHaveBeenCalledOnce();
 expect(from).not.toHaveBeenCalled();
});
it("cancels the previous clip window on a channel change",()=>{
 vi.useFakeTimers();
 const {result,rerender}=renderHook((ch:string)=>useVideoTrackWindow(ch),{initialProps:"a"});
 act(()=>vi.advanceTimersByTime(2000));expect(result.current).toBe(true);
 rerender("b");expect(result.current).toBe(false);
 act(()=>vi.advanceTimersByTime(6000));expect(result.current).toBe(false);
});
it("shows the invitation for ten seconds every ninety seconds and resets on input",()=>{
 vi.useFakeTimers();
 const {result}=renderHook(()=>useInvitation(true));
 act(()=>vi.advanceTimersByTime(90000));expect(result.current).toBe(true);
 act(()=>vi.advanceTimersByTime(10000));expect(result.current).toBe(false);
 act(()=>vi.advanceTimersByTime(80000));expect(result.current).toBe(true);
 fireEvent.keyDown(document,{key:"ArrowUp"});expect(result.current).toBe(false);
});

it("rejects unrelated lyrics and strips synchronized timestamps",()=>{
 const rows=[{artistName:"Outra banda",trackName:"Som",plainLyrics:"errado"},{artistName:"João & Maria",trackName:"Som",syncedLyrics:"[01:45.18]texto"}];
 expect(matchedLyrics(rows,"Som (Ao Vivo)","Joao e Maria")).toBe("texto");
 expect(matchedLyrics(rows,"Outra","Joao e Maria")).toBe("");
});
it("filters undersized, square and panoramic photos",()=>{
 expect(landscape(320,180)).toBe(true);
 expect(landscape(240,135)).toBe(false);
 expect(landscape(720,720)).toBe(false);
 expect(landscape(2048,400)).toBe(false);
});

it("rejects foreign, unowned and inactive channels for every station",()=>{
 const rows=[{user_id:"a",active:true},{user_id:"a"},{user_id:"b",active:true},{active:true},{user_id:"a",active:false}];
 expect(stationChannels(rows,"a")).toEqual([rows[0]]);
 expect(stationChannels(rows,"b")).toEqual([rows[2]]);
 expect(stationChannels(rows,"")).toEqual([]);
});

function PlaybackProbe(){
 const location=useLocation();
 return <output data-testid="playback">{JSON.stringify({path:location.pathname+location.search,queue:location.state?.top10Playlist})}</output>;
}
it("plays the selected station playlist without searching again for resolved clips",async()=>{
 rpc.mockReturnValueOnce({abortSignal:async()=>({data:[
  {titulo:"Primeira",artista:"A",videoId:"abcdefghijk"},
  {titulo:"Segunda",artista:"B",videoId:"01234567890"}
 ]})});
 render(<MemoryRouter initialEntries={["/positivafm/player"]}><QueryClientProvider client={new QueryClient()}>
 <R30Home owner="radio" user="member" enabled inCatalog program="Programa" listen={vi.fn()} catalog={vi.fn()} guest={vi.fn()}/><PlaybackProbe/>
 </QueryClientProvider></MemoryRouter>);
 fireEvent.click(await screen.findByText("Segunda"));
 await act(async()=>{});
 const state=JSON.parse(screen.getByTestId("playback").textContent!);
 expect(state.path).toBe("/positivafm/player/watch?top10=1&vid=01234567890");
 expect(state.queue.map((v:{title:string})=>v.title)).toEqual(["Primeira","Segunda"]);
 expect(rpc).toHaveBeenCalledWith("nexo_v24_top10_list",{p_radio:"radio"});
 expect(from).not.toHaveBeenCalled();
});
it("only links a liked track after a direct action and confirms the returned playlist",async()=>{
 rpc.mockReturnValueOnce({abortSignal:async()=>({data:[]})}).mockResolvedValueOnce({data:[{titulo:"Escolha",artista:"B"}]});
 render(<QueryClientProvider client={new QueryClient()}><TopSelection user="member" owner="radio" likes={[{titulo:"Escolha",artista:"B"}]}/></QueryClientProvider>);
 const button=await screen.findByRole("button",{name:"Adicionar ao Top 10 Escolha"}) as HTMLButtonElement;
 await waitFor(()=>expect(button.disabled).toBe(false));
 expect(rpc).toHaveBeenCalledTimes(1);fireEvent.click(button);
 expect(await screen.findByRole("button",{name:"Retirar Escolha do Top 10"})).toBeTruthy();
 expect(screen.getByText("#1")).toBeTruthy();
 expect(rpc).toHaveBeenLastCalledWith("nexo_v24_top10_mutate",{p_radio:"radio",p_action:"prepend",p_song:{titulo:"Escolha",artista:"B",capa:null}});
});

it("keeps ranking and friendship actions scoped to the selected listener and station",async()=>{
 const score={profile_id:"someone",nome:"Outro ouvinte",points:25};
 const calls={insert:vi.fn().mockResolvedValue({error:null})};
 const profile={select:()=>profile,eq:()=>profile,abortSignal:()=>profile,maybeSingle:async()=>({data:{id:"my-profile"}})};
 const friends={select:()=>friends,eq:()=>friends,or:()=>friends,abortSignal:async()=>({data:[]}),...calls};
 from.mockImplementation(name=>name==="player_listener_profiles"?profile:friends);
 rpc.mockImplementation(fn=>({abortSignal:async()=>({data:fn==="nexo_v25_listener_ranking"?[score]:false})}));
 render(<QueryClientProvider client={new QueryClient()}><Ranking user="member" owner="radio"/></QueryClientProvider>);
 const add=await screen.findByText("Adicionar amigo");
 expect(calls.insert).not.toHaveBeenCalled();
 fireEvent.click(add);
 expect(calls.insert).toHaveBeenCalledWith({radio_user_id:"radio",requester_id:"my-profile",recipient_id:"someone"});
 await act(async()=>{});
});

it("allows prepending to a full Top 10, preserving the unlike action",async()=>{
 const top=Array.from({length:10},(_,i)=>({titulo:`Faixa ${i}`,artista:"A",capa:null}));
 rpc.mockReturnValueOnce({abortSignal:async()=>({data:top})}).mockResolvedValueOnce({data:[{titulo:"Outra",artista:"B",capa:null},...top.slice(0,9)]});
 const unlike=vi.fn();
 render(<QueryClientProvider client={new QueryClient()}><TopSelection owner="radio" user="member" likes={[{id:"like1",titulo:"Outra",artista:"B"}]} onUnlike={unlike}/></QueryClientProvider>);
 await screen.findByText("#10");
 expect(screen.getByText("Seu Top 10")).toBeTruthy();
 expect(screen.queryByText(/10\/10/)).toBeNull();
 const add=screen.getByRole("button",{name:"Adicionar ao Top 10 Outra"}) as HTMLButtonElement;
 expect(add.disabled).toBe(false);
 fireEvent.click(screen.getByRole("button",{name:"Descurtir Outra"}));
 expect(unlike).toHaveBeenCalledWith("like1");
 fireEvent.click(add);
 await screen.findByRole("button",{name:"Retirar Outra do Top 10"});
 expect(screen.getByText("#1").closest("article")?.textContent).toContain("Outra");
 expect(screen.queryByRole("button",{name:"Retirar Faixa 9 do Top 10"})).toBeNull();
 expect(rpc).toHaveBeenCalledTimes(2);
});
