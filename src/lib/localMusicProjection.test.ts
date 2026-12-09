// @vitest-environment jsdom
import {expect,it,vi} from "vitest";
import {publishLocalMusicProjection,readLocalMusicProjection,clearLocalMusicProjection,LOCAL_MUSIC_PROJECTION_EVENT,projectLocalMusic} from "./localMusicProjection";
it("only exposes the confirmed playable track to its station, and clears blocked or logged-out state",()=>{
  const now=Date.now(),snapshot={cursor:"1",state:{playable:true,start_ms:now,artista:"A",musica:"B",duration_seconds:180,curiosity:"Text",curiosity_expires_ms:now+1000}};
  const listener=vi.fn();window.addEventListener(LOCAL_MUSIC_PROJECTION_EVENT,listener);
  try{
    publishLocalMusicProjection("a",snapshot);
    expect(readLocalMusicProjection("a")?.titulo).toBe("B");
    expect(readLocalMusicProjection("b")).toBeNull();
    expect(projectLocalMusic(snapshot,now+1000)?.curiosidade).toBe("");
    publishLocalMusicProjection("a",{...snapshot,state:{...snapshot.state,playable:false}});
    expect(readLocalMusicProjection("a")).toBeNull();
    clearLocalMusicProjection("a");expect(listener).toHaveBeenCalledTimes(3);
  }finally{window.removeEventListener(LOCAL_MUSIC_PROJECTION_EVENT,listener);}
});
