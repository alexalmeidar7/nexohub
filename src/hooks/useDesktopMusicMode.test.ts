import {describe,it,expect} from "vitest";
import {classifyDesktopMusic,stationMusicMode} from "./useDesktopMusicMode";
const owner="11111111-1111-4111-8111-111111111111",sourceOwner="22222222-2222-4222-8222-222222222222";
describe("exclusive music authority",()=>{
  it("uses cloud only after an explicitly disabled native authority",()=>{
    expect(classifyDesktopMusic(null)).toEqual({kind:"cloud"});
    expect(classifyDesktopMusic(undefined).kind).toBe("blocked");
    expect(classifyDesktopMusic({owner,sourceOwner,operational:false}).kind).toBe("blocked");
    expect(classifyDesktopMusic({owner,sourceOwner,operational:true,slug:"../wrong"}).kind).toBe("blocked");
  });
  it("refuses station mismatch without falling back to cloud",()=>{
    const mode=classifyDesktopMusic({owner,sourceOwner,operational:true,slug:"synthetic"});
    expect(stationMusicMode(mode,sourceOwner).kind).toBe("local");
    expect(stationMusicMode(mode,owner).kind).toBe("blocked");
    expect(stationMusicMode(mode,null).kind).toBe("blocked");
  });
});
