import {importTrackKey} from './curiosityImport';
export function mergeCuriosityRows<T extends {id:string;artista:string;musica:string;curiosidade?:string|null}>(old:T[],incoming:T[],onlyKnown=false):T[]{
 const all=new Map<string,T>();for(const row of [...old,...incoming]){if(onlyKnown&&!row.curiosidade?.trim())continue;const key=importTrackKey(row.artista,row.musica);const previous=all.get(key);if(!previous||row.curiosidade?.trim()||!previous.curiosidade?.trim())all.set(key,row);}
 return [...all.values()];
}
