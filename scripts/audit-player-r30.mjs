import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";

const base="e2366456b4bef31e911ac01b8d097dcf1371232f";
const folder="firetv/native-tv/src/main/kotlin/br/com/nexobrasil/nexoplayer/nativecore";
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:16*1024*1024});
const files=git("ls-tree","--name-only",base+":"+folder).trim().split("\n").filter(f=>f.endsWith(".kt"));
const native=Object.fromEntries(files.map(f=>[f.slice(0,-3),git("show",base+":"+folder+"/"+f)]));
const sha=s=>createHash("sha256").update(s).digest("hex");
const tv="src/components/player/tv/";
const reference={
  NativePerformance:"R30Performance",NexoTvParity:"R30Web R30Guest",
  NativeAccountProfiles:"OttProfiles OttMyRadio R30Social",NativeActivity:"PlayerHub Player",NativeAdMetrics:"OttCommercialSlot TvCommercialPlayback",
  NativeCommunity:"OttPair OttInteractionShared WebLiveChat",NativeFriends:"R30Social OttMyRadio",
  NativeInteractionInvitation:"useR30Motion OttWatch",NativeLayout:"OttFrame OttHome OttWatch R30Pause",NativeMosaic:"OttNativeMosaic r30Mosaic AudioPlayerScreen",
  NativePanels:"OttInteractivity OttInteractionShared",NativePreroll:"TvCommercialPlayback",NativeProductAd:"OttCommercialSlot",
  NativeRewards:"OttNativeRewards",NativeTrackMotion:"OttWatch OttWatchArtistCycle useNexoAudioIdle",NativeV22Chat:"WebLiveChat",
  NativeV23Social:"R30Social",NativeWeatherIcon:"NexoTvClimateHeader",NativeYoutubeAdapter:"R30Vod",
  NexoHomeLoading:"R30Panels OttSkeleton",NexoProfileSkeleton:"OttSkeleton OttProfiles",
  NexoV8Ui:"R30Panels OttInteractionShared OttSkeleton",NexoV9Streaming:"OttWatch tvAudio",PcmSpectrum:"OttAudioSpectrum",
  R19SmartBackground:"OttWatchArtistCycle",R20CommunityVoting:"OttBattle OttInteractivity",
  R21PlayerUi:"OttWatch useR30Motion",R22InteractionIcon:"OttInteractionShared",R23HomeCards:"R30Home",
  R25Motion:"R30Social OttHome",R26ChannelInvitation:"useR30Motion OttWatch",StartupSplash:"R30Startup PlayerHub SplashScreen",
  TvViewport:"OttFrame R30Startup",GatewaySchedule:"PlayerHub PlayerHome",HouseMixClient:"PlayerHub PlayerHome Player AudioPlayerScreen",
  HouseMixContracts:"r30Channels PlayerHome",NativeMusicWake:"Player",NativePrerollFrequency:"TvCommercialPlayback",
  NativeServerClock:"Player",NativeSmartAudio:"tvAudio Player",NativeSmartSync:"Player",NativeServices:"PlayerHome R30Social",
  PositivaBreakTimeline:"TvCommercialPlayback",R20BackgroundPolicy:"r30Media",R20ChatRows:"WebLiveChat",R20Lyrics:"r30Media",
  R21PlayerRules:"OttScheduleGrid useR30Motion",R22LandscapePhotos:"r30Media",R23Rules:"R30Home",R24Rules:"r30Media",
  R24SmartBackground:"r30Media",R24SmartNavigation:"useOttRemote",R25Rules:"R30Social",R26Rules:"r30Media",
  R27FocusRing:"R30Web",R27Rules:"R30Home R30Web",R28Rules:"r30Channels R30Web",R28StationUi:"R30Web",
  R29BackgroundRules:"r30Media",R29TopBackgrounds:"R30Home r30Media",R30PerformanceRules:"PlayerHome OttNativeMosaic"
};
const overrides=[
 [/^NativeProfiles$|^ProfileCircle$|^R18ProfileBackdrop$/,"OttProfiles R30Guest"],
 [/^R20UpcomingPrograms$/,"OttScheduleGrid"],[/^Schedule$|^NexoSchedule/,"NexoTvScheduleGridPortraits"],
 [/^ReminderButton/,"TvProgramReminders"],[/^NexoV18Catalog|^NexoV18Card|CategoryBadge/,"R30Catalog"],
 [/Vod|BetweenClips|ClipInfo|Timeline/,"R30Vod"],[/^NativeSearch/,"R30Panels"],[/CepContent/,"NexoTvClimateHeader"],
 [/^NativeHistory/,"NexoTvHistoryCarousel"],[/^NativeWeatherContent/,"NexoTvWeatherPanel"],
 [/^NativeLyrics/,"OttInteractivity r30Media"],[/^HomeProgramInfo|TopSeal/,"R30Home"],
 [/^NativePause/,"OttWatch TvCommercialPlayback"],[/^WatchHeader|ChannelButton|VideoChannelCard/,"OttWatch"],
 [/^Clock|WeatherAlert/,"NexoTvClimateHeader"],[/^NativePair/,"OttPair"],[/^NexoV8Confirm/,"R30Panels"],
 [/^Header$|^RailItem/,"OttHome"],[/^NativeMosaicCard/,"OttNativeMosaic"]
];
const find=name=>{
 for(const dir of [tv,"src/pages/","src/pages/player/"])for(const ext of [".tsx",".ts",".css"]){
  const path=dir+name+ext;if(existsSync(path))return path;
 }
 throw Error("Sem arquivo "+name);
};
const sources=new Map();
function link(name){
 const file=find(name);
 if(!sources.has(file))sources.set(file,readFileSync(file,"utf8"));
 return "["+name+"](../"+file+")";
}
const screens=native.NativeActivity.match(/enum class Screen\s*\{([^}]+)/)[1].trim().split(/,\s*/);
const out=["# Inventário verificável da PR 384","",
 "Base Android `"+base+"`. Rotas enumeradas por NativeActivity.kt: "+screens.join(", ")+".",
 "","A tabela aponta o componente Web a revisar. O vínculo é uma indicação de responsabilidade, sem certificação de equivalência. Os números são contagens de chamadas de posicionamento u.at e transições tween no trecho Kotlin, incluindo ramos condicionais. As linhas correspondem ao objeto Git fixado, não ao diretório Android local.","",
 "| Fonte R30 e linha | Componente ou regra | Web | Posições | Transições |",
 "|---|---|---|---:|---:|"];
let count=0;
for(const [file,source] of Object.entries(native)){
 const entries=[...source.matchAll(/@Composable\s+(?:(?:internal|private|public|inline)\s+)*fun\s+(?:\w+\.)?(\w+)\s*\(/g)];
 const methods=[...source.matchAll(/\bfun\s+(?:\w+\.)?(\w+)\s*\(/g)].map(m=>m[1]);
 if(!entries.length)entries.push({index:0,1:[...new Set(methods)].join(", ")||file});
 else count+=entries.length;
 entries.forEach((entry,i)=>{
   const name=entry[1],line=source.slice(0,entry.index).split("\n").length;
   const text=source.slice(entry.index,entries[i+1]?.index??source.length);
   const owners=overrides.find(([rx])=>rx.test(name))?.[1]||reference[file];
   const targets=owners?owners.split(" ").map(link).join(" "):"Sem equivalente Web mapeado";
   out.push("| "+file+".kt L"+line+" | "+name+" | "+targets+" | "+(text.match(/\bu\.at\(/g)||[]).length+" | "+(text.match(/\btween\(/g)||[]).length+" |");
 });
}
out.push("","## Controle de alterações","","Foram lidos "+files.length+" arquivos Kotlin e identificadas "+count+" declarações Compose. Para conferir uma linha, use `git show "+base.slice(0,9)+":"+folder+"/NativeLayout.kt` com o arquivo da tabela.","",
 "SHA-256 dos arquivos Web mapeados com finais de linha LF","","| Arquivo | SHA-256 |","|---|---|");
for(const css of ["R30Startup","R30Guest","R30Panels","R30Web","R30Catalog","R30Vod"]){
 const path=tv+css+".css";sources.set(path,readFileSync(path,"utf8"));
}
for(const [file,source] of [...sources].sort(([a],[b])=>a.localeCompare(b)))out.push("| "+file+" | "+sha(source.replace(/\r\n/g,"\n"))+" |");
const result=out.join("\n")+"\n",path="docs/PLAYER_WEB_R30_INVENTARIO.md";
if(process.argv.includes("--check")){
 if(readFileSync(path,"utf8").replace(/\r\n/g,"\n")!==result)throw Error("Inventário divergente. Revise a implementação antes de regenerar.");
}else writeFileSync(path,result);
console.log(files.length,"Kotlin,",count,"Compose,",sources.size,"Web");
