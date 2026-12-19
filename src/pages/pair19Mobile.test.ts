import {describe,it,expect} from "vitest";
import {pair19QrCode,pair19DialValue,pair19AdAfter,pair19PresenterCategory} from "./pair19Mobile";
describe("Nexo Mobile R19",()=>{
 it("extracts pairing only from correct station and trusted host",()=>{expect(pair19QrCode("1234","positivafm")).toBe("1234");expect(pair19QrCode("https://housemix.nexobrasil.net/positivafm/pair?code=0123","positivafm")).toBe("0123");expect(pair19QrCode("https://housemix.nexobrasil.net/interativafm/pair?code=0123","positivafm")).toBe("");expect(pair19QrCode("https://example.org/positivafm/pair?code=0123","positivafm")).toBe("");});
 it("places advertisements after every eight messages",()=>{expect(Array.from({length:40},(_,i)=>i).filter(pair19AdAfter)).toEqual([7,15,23,31,39]);});
 it("accepts only presenters, not guests or journalists",()=>{expect(pair19PresenterCategory({categoria:"Apresentador"})).toBe(true);expect(pair19PresenterCategory({categoria:"Convidado",cargo:"Locutor"})).toBe(false);expect(pair19PresenterCategory({categoria:"Jornalista"})).toBe(false);expect(pair19PresenterCategory({cargo:"Locutor / Apresentador"})).toBe(true);});
 it("maps rotary slider to zero, half and full",()=>{const rect={left:0,top:0,width:100,height:100};expect(pair19DialValue(0,100,rect)).toBeCloseTo(0);expect(pair19DialValue(50,0,rect)).toBeCloseTo(.5);expect(pair19DialValue(100,100,rect)).toBeCloseTo(1);});
});
