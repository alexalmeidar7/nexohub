import { describe,it,expect } from "vitest";
import { expandInteractionAd, INTERACTIVITY_PLACEMENTS } from "./interactivityAds";
describe("Interatividade ADS",()=>{
 it("delivers one identical banner to the four existing placements",()=>{
  const media={placement:"interactivity_ads",url:"https://test.invalid/banner.png",link:"https://test.invalid",duration:15,clickable:true};
  const items=expandInteractionAd(media);
  expect(items.map(m=>m.placement)).toEqual(INTERACTIVITY_PLACEMENTS);
  expect(items.every(m=>m.url===media.url&&m.link===media.link&&m.duration===media.duration&&m.clickable)).toBe(true);
  expect(media.placement).toBe("interactivity_ads");
 });
});
