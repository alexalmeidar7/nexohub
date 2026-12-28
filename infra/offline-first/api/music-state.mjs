import { createHash } from "node:crypto";
export const label = value => String(value ?? "").normalize("NFC").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
const breaks = new Set(["break","intervalo","commercial break","intervalo comercial"]);
const titles = new Set(["sem título","sem titulo","aguardando leitura...","sem reprodução","sem reproducao","standby musical","stopped"]);
const artists = new Set(["desconhecido","standby musical","stopped"]);
// A registered word matches whole words only: RAMP blocks "RAMP 01" and "RAMPS", never "TRAMPOLIM".
const matchers=new Map();
export function wordMatcher(term) {
  const n=label(term);
  let match=matchers.get(n);
  if(!match){
    const expression=n?new RegExp("(?<!\\p{L})"+n.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"s?(?!\\p{L})","u"):null;
    match=text=>!!expression&&expression.test(text);
    if(matchers.size>5000)matchers.clear();
    matchers.set(n,match);
  }
  return match;
}
// terms: the registered words, or {words,songs} with the exact songs the cleaning robot blocked (music-cleaning.mjs).
export function validTrack(artist,title,terms=[]) {
  const a=label(artist),t=label(title),words=Array.isArray(terms)?terms:terms.words;
  return !!a && !!t && !breaks.has(a) && !breaks.has(t) && !titles.has(t) && !artists.has(a) &&
    !(terms.songs?.has(a+"\n"+t))&&!words.some(term=>{const match=wordMatcher(term);return match(a)||match(t);});
}
export function validateMusicInput(input,now=Date.now()) {
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!["start_ms","artista","musica","duration_seconds","cover"].includes(k)))return null;
  const {start_ms,artista,musica,duration_seconds,cover=""}=input;
  if(!Number.isSafeInteger(start_ms)||start_ms<946684800000||start_ms>=4102444800000||start_ms>now+5000||
    typeof artista!=="string"||typeof musica!=="string"||artista.length>500||musica.length>500||
    !Number.isInteger(duration_seconds)||duration_seconds<0||duration_seconds>86400||typeof cover!=="string"||
    cover.length>2048||(cover&&!/^https:\/\/|^\/__housemix_program_media\/[a-f0-9]{64}$/.test(cover)))return null;
  if(!!artista.trim()!==!!musica.trim())return null;
  return {start_ms,artista:artista.trim(),musica:musica.trim(),duration_seconds,cover};
}
// The curiosity stays for the whole song; the next song replaces it.
const CURIOSITY_MS=12*60*60*1000;
// blocked: {cover,artist} of a blocked song (its name never leaves this state).
export function musicTransition(previous,input,terms,curiosity,now=Date.now(),blocked=null) {
  if(previous&&input.start_ms<previous.start_ms)return {error:"stale_music_start"};
  const playable=validTrack(input.artista,input.musica,terms);
  const identity=createHash("sha256").update(JSON.stringify([label(input.artista),label(input.musica)])).digest("hex");
  const fresh=!previous||input.start_ms!==previous.start_ms;
  if(!fresh&&identity!==previous.identity)return {error:"music_start_conflict"};
  if(!fresh&&!previous.playable&&playable)return {error:"music_start_conflict"};
  const text=playable?(fresh?(typeof curiosity==="string"?curiosity:""):(previous.curiosity_expires_ms>now?previous.curiosity:"")):"";
  const explicitBreak=breaks.has(label(input.artista))||breaks.has(label(input.musica));
  const state={...input,identity,playable,public_break:explicitBreak,public_break_duration:explicitBreak?input.duration_seconds:0,artista:playable?input.artista:"",musica:playable?input.musica:"",
    cover:playable?input.cover:"",duration_seconds:playable?input.duration_seconds:0,curiosity:text,
    curiosity_expires_ms:text?(fresh?now+CURIOSITY_MS:previous.curiosity_expires_ms):null};
  const images=!playable&&!explicitBreak?blocked:null;
  if(images&&(images.cover||images.artist))state.blocked_images={cover:images.cover||"",artist:images.artist||""};
  return {state,recordPlay:playable&&fresh};
}
