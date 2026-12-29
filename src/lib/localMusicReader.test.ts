// @vitest-environment jsdom
import {describe,it,expect,vi} from "vitest";
import {observeLocalTrack,startLocalMusicReader} from "./localMusicReader";
import {JORNAL_FM_USER_ID} from "./jornalFmTxt";
import {CULTURA_FM_USER_ID} from "./culturaFmXml";
const now=Date.now(),xml=(a:string,t:string)=>`<musica><interprete>${a}</interprete><titulo>${t}</titulo><duracao>180</duracao></musica>`;
describe("local automation reader",()=>{
  it("reuses XML, Jornal TXT and Cultura MediaTouch parsers",()=>{
    const parse=(owner:string,content:string)=>observeLocalTrack(owner,{content,lastModified:now},null,now)?.track;
    expect(parse("synthetic",xml("Artist","Song"))).toMatchObject({artista:"Artist",musica:"Song",duration_seconds:180,start_ms:now});
    expect(parse(JORNAL_FM_USER_ID,"ARTIST - SONG")).toMatchObject({artista:"ARTIST",musica:"SONG"});
    expect(parse(CULTURA_FM_USER_ID,'<PlayList><Entry Event="00" Title="Song" Artist="Artist" Duration="180000"/></PlayList>')).toMatchObject({artista:"Artist",musica:"Song",duration_seconds:180});
    expect(()=>parse("synthetic","<musica><titulo>partial")).toThrow();
    expect(parse("synthetic","<musica><categoria>STOPPED</categoria></musica>")).toMatchObject({artista:"",musica:""});
  });
  it("does not duplicate a play from repeated file writes or a restarted reader",()=>{
    const first=observeLocalTrack("synthetic",{content:xml("A","B"),lastModified:now},null,now)!;
    expect(observeLocalTrack("synthetic",{content:xml("A","B"),lastModified:now+1000},first.observation,now+1000)).toBeNull();
    expect(observeLocalTrack("synthetic",{content:xml("C","D"),lastModified:now+1000},first.observation,now+1000)?.track.start_ms).toBe(now+1000);
  });
  it("retries the same candidate on persistence failure before reading the next file",async()=>{
    vi.useFakeTimers();
    const read=vi.fn().mockResolvedValueOnce({content:xml("A","B"),lastModified:now}).mockResolvedValue({content:xml("C","D"),lastModified:now+1000});
    const enqueue=vi.fn().mockRejectedValueOnce(new Error("disk")).mockResolvedValue({});
    const save=vi.fn(),onError=vi.fn();
    const runtime=startLocalMusicReader({owner:"synthetic",read,enqueue,load:()=>null,save,onError,interval:100});
    try{
      await vi.advanceTimersByTimeAsync(0);
      expect(onError).toHaveBeenCalledTimes(1);expect(save).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      expect(enqueue.mock.calls[1][0]).toEqual(enqueue.mock.calls[0][0]);expect(read).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(enqueue.mock.calls[2][0].musica).toBe("D");expect(save).toHaveBeenCalledTimes(2);
    }finally{runtime.stop();vi.useRealTimers();}
  });
});

it("lê a linha Event 00 do MediaTouch em qualquer rádio, com a hora do arquivo",()=>{
  const entry=(event:string,title:string,artist:string,time:string,ms="268657")=>`<Entry Event="${event}" Type="Playing" Category="INT" Id="1" Title="${title}" Artist="${artist}" Album="" Duration="${ms}" StartTime="${time}"/>`;
  const file=(...rows:string[])=>`<PlayList>\n${rows.join("\n")}\n</PlayList>`,at=new Date(2026,11,27,22,1,25).getTime(),now=at+35000;
  const old=entry("01","TEMPO AO TEMPO (MAI17)","LUCAS E ORELHA","Dom Dez 27 21:57:52 2026");
  const read=(content:string,previous:any=null,time=now)=>observeLocalTrack("0f7a1f7e-0000-4000-8000-000000000001",{content,lastModified:time},previous,time);
  const first=read(file(entry("00","Nothing Else Matters","Lionel Richie","Dom Dez 27 22:01:25 2026"),old))!;
  expect(first.track).toMatchObject({musica:"Nothing Else Matters",artista:"Lionel Richie",duration_seconds:269,start_ms:at});
  expect(read(file(entry("00","Nothing Else Matters","Lionel Richie","Dom Dez 27 22:01:25 2026"),old),first.observation)).toBeNull();
  // A ordem das linhas não importa, e o "&" chega certo.
  const next=read(file(old,entry("00","Eduardo &amp; Mônica","Legião Urbana","Dom Dez 27 22:05:54 2026","8000")),first.observation,at+270000)!;
  expect(next.track).toMatchObject({musica:"Eduardo & Mônica",artista:"Legião Urbana",duration_seconds:8});
  // Relógio da automação atrasado: a música nova entra pela hora em que o arquivo foi escrito; arquivo velho continua fora.
  const late=file(entry("00","Fixação","Kid Abelha","Dom Dez 27 22:00:50 2026"));
  expect(read(late,first.observation,at+60000)!.track).toMatchObject({musica:"Fixação",start_ms:at+60000});
  expect(observeLocalTrack("x",{content:late,lastModified:at-1000},first.observation,at+60000)).toBeNull();
});
