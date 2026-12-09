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
