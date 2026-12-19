import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import OttMyRadio from "./OttMyRadio";
import type {OttProfileData} from "./OttProfiles";
const {from,points}=vi.hoisted(()=>({from:vi.fn(),points:vi.fn().mockResolvedValue(17)}));
vi.mock("@/lib/playerSession",()=>({getPlayerSessionUserId:()=>"owner"}));
vi.mock("@/integrations/supabase/playerClient",()=>({playerSupabase:{from}}));
vi.mock("./OttNativeRewards",()=>({readNexoPoints:points}));
vi.mock("@/lib/profileSync",()=>({onProfileChanged:()=>()=>{},emitProfileChanged:vi.fn()}));
vi.mock("./OttArtwork",()=>({default:()=>null}));
vi.mock("@/lib/playerTvApp",()=>({isPlayerTvApp:()=>false}));
afterEach(()=>{cleanup();vi.clearAllMocks()});
const props={owner:"station",userId:"owner",profileId:"secondary",profile:{nome:"Perfil"} as OttProfileData,
 mobileUrl:"",onClose:vi.fn(),onProfiles:vi.fn(),onEdit:vi.fn(),onLogout:vi.fn()};
it("keeps account data out of secondary likes while exposing the R30 ranking tab",async()=>{
 render(<OttMyRadio {...props}/>);
 await waitFor(()=>expect(screen.getByText("17 pontos")).toBeTruthy());
 expect(points).toHaveBeenCalledWith("station","secondary");
 expect(screen.getByText("Top ouvintes")).toBeTruthy();
 expect(screen.queryByText("Sair da conta Google")).toBeNull();
 fireEvent.click(screen.getByText("Músicas curtidas"));
 expect(screen.getByText(/Curtidas individuais/)).toBeTruthy();
 expect(from).not.toHaveBeenCalled();
});
it("refuses a mismatched listener before querying private data",()=>{
 render(<OttMyRadio {...props} userId="other"/>);
 expect(screen.getByText(/Conecte sua conta/)).toBeTruthy();
 expect(from).not.toHaveBeenCalled();
 expect(points).not.toHaveBeenCalled();
});
