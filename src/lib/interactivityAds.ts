export const INTERACTIVITY_PLACEMENTS = ["chat_ads","poll_ads","weather_ads","lyrics_ads"] as const;
export function expandInteractionAd<T extends {placement:string}>(media:T) {
  return INTERACTIVITY_PLACEMENTS.map(placement=>({...media,placement}));
}
