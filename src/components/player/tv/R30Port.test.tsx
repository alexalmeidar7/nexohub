import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {MemoryRouter} from "react-router-dom";
import {R30Catalog,catalogEpisodes,catalogGroups} from "./R30Catalog";
import {R30Vod,vodResume,vodLimit,vodTime} from "./R30Vod";
import {R30Guest} from "./R30Guest";
import {R30Search} from "./R30Panels";
import {createRef} from "react";

vi.mock("./tvAudio",()=>({setTvRadioStandby:vi.fn()}));
vi.mock("./OttNativeRewards",()=>({activeNexoProfile:()=>""}));
vi.mock("@/lib/playerTvApp",async original=>({
  ...await original<typeof import("@/lib/playerTvApp")>(),isPlayerOtt:()=>true,isPlayerTvApp:()=>false,
}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()});
const channels=["a","b"].map(id=>({id,type:"catalog",name:"Programa"}));
const queue=["abcdefghijk","12345678901"].map((videoId,i)=>({videoId,title:"Episódio "+i,thumbnail:"/cover.png",published:"2026-12-1"+i}));

it("groups catalog rows without mixing live channels or duplicate clips",()=>{
  const groups=catalogGroups([...channels,{id:"x",name:"Vivo",type:"video_live"}]);
  expect(groups).toHaveLength(1);
  const rows=catalogEpisodes(groups[0].rows,{a:[queue[0]],b:[...queue,{...queue[0],videoId:"invalid"}]});
  expect(rows.map(x=>x.channelId)).toEqual(["b","a"]);
});
it("opens the requested program and orders its episodes newest first",()=>{
  const pick=vi.fn();
  const view=(detail:string|null)=><MemoryRouter><R30Catalog detail={detail} channels={channels} videos={{a:queue}}
    top={<span>Playlist</span>} programs={[]} pick={pick}/></MemoryRouter>;
  const page=render(view(null));
  fireEvent.click(screen.getByRole("button",{name:"Programa"}));
  expect(pick).toHaveBeenCalledWith("a");
  page.rerender(view("a"));
  expect(screen.getAllByRole("button")[0].textContent).toBe("Episódio 1");
});
it("starts music at zero, resumes series and bounds scrubbing",()=>{
  expect(vodResume(true,51,90)).toBe(0);
  expect(vodResume(false,51,90)).toBe(51);
  expect(vodResume(false,89,90)).toBe(0);
  expect(vodLimit(-3,100)).toBe(0);
  expect(vodLimit(124,100)).toBe(99);
  expect(vodTime(3665)).toBe("1:01:05");
});
it("owns one decoder, advances only on ended and releases it on unmount",async()=>{
  const destroy=vi.fn(),exit=vi.fn(),started:string[]=[];
  let state:(e:{data:number})=>void;
  class Decoder {
    constructor(_:HTMLElement,opts:{videoId:string;events:{onReady:(e:{target:Decoder})=>void;onStateChange:typeof state}}){
      started.push(opts.videoId);state=opts.events.onStateChange;opts.events.onReady({target:this});
    }
    playVideo=vi.fn();destroy=destroy;setVolume=vi.fn();unMute=vi.fn();getCurrentTime=()=>1;getDuration=()=>90;
  }
  vi.stubGlobal("YT",{Player:Decoder});
  const view=render(<R30Vod queue={queue} selected={queue[0].videoId} owner="station" user="member" top
    catalog="Seu Top10" volume={60} muted={false} mute={vi.fn()} blocked={false} exit={exit}/>);
  await waitFor(()=>expect(started).toHaveLength(1));
  act(()=>state({data:2}));
  expect(started).toHaveLength(1);
  act(()=>state({data:0}));
  await waitFor(()=>expect(started).toHaveLength(2));
  expect(destroy).toHaveBeenCalledTimes(1);
  act(()=>state({data:0}));
  expect(exit).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(destroy).toHaveBeenCalledTimes(2);
});
it("provides the nine bundled visitor avatars without a remote write",()=>{
  const change=vi.fn();
  render(<R30Guest avatar="" name="Visitante" editing draft={{nome:"Local",avatar_url:""}} edit={vi.fn()}
    enter={vi.fn()} save={vi.fn()} cancel={vi.fn()} connect={vi.fn()} change={change}/>);
  expect(screen.getAllByRole("button",{name:/Avatar /})).toHaveLength(9);
  fireEvent.click(screen.getByRole("button",{name:"Avatar 9"}));
  expect(change).toHaveBeenCalledWith({avatar_url:"/avatars/usr-8.png"});
});
it("uses the native keyboard and exposes recent terms",()=>{
  const change=vi.fn();
  const panel=(query:string)=><R30Search query={query} change={change} hits={[]} recent={["Rádio"]}
    input={createRef()} select={vi.fn()} close={vi.fn()} loading={false}/>;
  const view=render(panel(""));
  fireEvent.click(screen.getByText("Rádio"));
  expect(change).toHaveBeenCalledWith("Rádio");
  view.rerender(panel("a".repeat(120)));
  expect(screen.queryByRole("button",{name:"Q"})).toBeNull();
  const input=screen.getByRole("textbox",{name:"Buscar em tudo"});
  expect(input.getAttribute("maxlength")).toBe("120");
  fireEvent.change(input,{target:{value:"Rádio"}});
  expect(change).toHaveBeenLastCalledWith("Rádio");
});

import {mosaicRect} from "./r30Mosaic";
import {PauseCard,pauseVideo} from "./R30Pause";

it("fits incomplete mosaic rows, lifting the grid when the tray opens",()=>{
 const number=(percent:string)=>parseFloat(percent);
 const pair=mosaicRect(2,1,false);
 expect(number(pair.left)*19.2).toBeCloseTo(190);
 expect(number(pair.width)*19.2).toBeCloseTo(540);
 expect(number(mosaicRect(2,0,true).width)*19.2).toBeCloseTo(440);
 for(const n of [3,5,7,9]){
   const last=mosaicRect(n,n-1,true);
   expect(number(last.top)*10.8+number(last.height)*10.8+47).toBeLessThan(875);
   expect(number(last.top)*10.8+60).toBeCloseTo(number(mosaicRect(n,n-1,false).top)*10.8);
 }
});
it("recognizes signed pause videos and restores focus on resume",()=>{
 expect(pauseVideo("https://example.org/spot.M3U8?x=2")).toBe(true);
 expect(pauseVideo("https://example.org/spot.jpg?from=spot.mp4")).toBe(false);
 const resume=vi.fn();
 render(<button>Origem</button>);
 const previous=screen.getByText("Origem");previous.focus();
 const view=render(<PauseCard title="Programa" resume={resume}/>);
 expect(document.activeElement).toBe(screen.getByLabelText("Retomar reprodução"));
 fireEvent.click(document.activeElement!);
 expect(resume).toHaveBeenCalledOnce();
 view.unmount();expect(document.activeElement).toBe(previous);
});
it("excludes a rejected Top 10 video and ignores terminal events from the failed decoder",async()=>{
 const started:string[]=[];
 let events:{onError:(e:{data:number})=>void;onStateChange:(e:{data:number})=>void};
 class Decoder {
   constructor(_:HTMLElement,options:{videoId:string;events:typeof events}){events=options.events;started.push(options.videoId)}
   destroy=vi.fn();
 }
 const alternate=vi.fn().mockResolvedValue("zyxwvutsrqp");
 vi.stubGlobal("YT",{Player:Decoder});
 render(<R30Vod queue={queue} selected={queue[0].videoId} owner="station" user="member" top alternate={alternate}
   catalog="Seu Top10" volume={60} muted={false} mute={vi.fn()} blocked={false} exit={vi.fn()}/>);
 await waitFor(()=>expect(started).toHaveLength(1));
 act(()=>{events.onError({data:150});events.onStateChange({data:0})});
 await waitFor(()=>expect(started).toEqual([queue[0].videoId,"zyxwvutsrqp"]));
 expect(alternate).toHaveBeenCalledWith(queue[0],[queue[0].videoId],expect.anything());
});
