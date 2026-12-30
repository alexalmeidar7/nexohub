import sound from "@/assets/sounds/success-point.mp3";

/** The sound of the points. Off until somebody turns it on: in some stations the sound of the computer goes on air. */
export type SoundPlace = "vmix" | "locutor";
export type ScoreSound = { on: boolean; volume: number };
export const SCORE_SOUND_NAME = "Success_Point.mp3";
const key = (place: SoundPlace) => "housemix:score-sound:" + place, GAP = 250;
const clean = (value: unknown): ScoreSound => { const saved = (value ?? {}) as Partial<ScoreSound>, volume = Math.round(Number(saved.volume)); return { on: saved.on === true, volume: Number.isFinite(volume) && saved.volume !== undefined ? Math.min(100, Math.max(0, volume)) : 70 }; };
export function readScoreSound(place: SoundPlace): ScoreSound { try { return clean(JSON.parse(localStorage.getItem(key(place)) || "{}")); } catch { return clean(null); } }
export function saveScoreSound(place: SoundPlace, value: ScoreSound) { try { localStorage.setItem(key(place), JSON.stringify(clean(value))); } catch { /* kept only while the window is open */ } }
let player: HTMLAudioElement | null = null, last = 0;
export async function playSound(volume: number) {
  player ??= new Audio(sound); player.volume = Math.min(1, Math.max(0, volume / 100)); player.currentTime = 0;
  await player.play();
}
/** Several points at the same moment make one sound. */
export function playScore(place: SoundPlace) {
  const saved = readScoreSound(place), time = Date.now();
  if (!saved.on || !saved.volume || time - last < GAP) return;
  last = time; void playSound(saved.volume).catch(error => console.warn("[Som da pontuação]", error));
}
