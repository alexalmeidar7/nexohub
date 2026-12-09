export type LocalMusicSnapshot={cursor:string;state:{playable:boolean;start_ms:number;artista:string;musica:string;duration_seconds:number;curiosity:string;curiosity_expires_ms:number|null}|null};
export type LocalMusicDisplay={titulo:string;artista:string;duracao:number;capa:string;curiosidade:string;start_ms:number};
const projections=new Map<string,LocalMusicDisplay|null>();
export const LOCAL_MUSIC_PROJECTION_EVENT="housemix:local-music-projection";
export function projectLocalMusic(snapshot:LocalMusicSnapshot|null,now=Date.now()):LocalMusicDisplay|null{
  const state=snapshot?.state;
  if(!state?.playable||!state.artista||!state.musica||!Number.isSafeInteger(state.start_ms))return null;
  return {titulo:state.musica,artista:state.artista,duracao:state.duration_seconds,capa:"",
    curiosidade:state.curiosity_expires_ms&&state.curiosity_expires_ms>now?state.curiosity:"",start_ms:state.start_ms};
}
export function publishLocalMusicProjection(owner:string,snapshot:LocalMusicSnapshot|null){
  const value=projectLocalMusic(snapshot);
  projections.set(owner,value);
  window.dispatchEvent(new CustomEvent(LOCAL_MUSIC_PROJECTION_EVENT,{detail:{owner}}));
}
export function readLocalMusicProjection(owner:string|null|undefined){
  return owner?projections.get(owner)??null:null;
}
export function clearLocalMusicProjection(owner:string){
  projections.delete(owner);
  window.dispatchEvent(new CustomEvent(LOCAL_MUSIC_PROJECTION_EVENT,{detail:{owner}}));
}
