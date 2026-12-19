import {describe,it,expect} from "vitest";
import {uniqueVideoChannels,videoSourceKey,isRegisteredPositivaCast} from "./r30Channels";
describe("R02 video channel identity",()=>{
 it("keeps distinct streams, collapses same id and equivalent video URLs",()=>{
  const rows=[{id:"a",url:"https://example.com/a.m3u8"},{id:"a",url:"https://example.com/a.m3u8"},{id:"b",url:"https://youtu.be/uPeZ68nIPUY"},{id:"virtual",url:"https://www.youtube.com/watch?v=uPeZ68nIPUY"},{id:"c",url:"https://example.com/b.m3u8"}];
  expect(uniqueVideoChannels(rows).map(x=>x.id)).toEqual(["a","b","c"]);
  expect(uniqueVideoChannels(rows,"virtual").map(x=>x.id)).toEqual(["a","virtual","c"]);
 });
 it("recognizes configured Cast names without mistaking other stations",()=>{
  expect(isRegisteredPositivaCast("Positivacast")).toBe(true);
  expect(isRegisteredPositivaCast("Positiva Cast")).toBe(true);
  expect(isRegisteredPositivaCast("Outro Cast")).toBe(false);
 });
 it("preserves distinct signed streams",()=>{
  expect(videoSourceKey("https://example.com/live?token=1")).not.toBe(videoSourceKey("https://example.com/live?token=2"));
 });
});
