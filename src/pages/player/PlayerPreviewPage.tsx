import {Component,useEffect,useLayoutEffect,useState,type ReactNode} from 'react';
import {BrowserRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {TooltipProvider} from '@/components/ui/tooltip';
import OttProfiles from '@/components/player/tv/OttProfiles';
import OttHome from '@/components/player/tv/OttHome';
import OttWatch from '@/components/player/tv/OttWatch';
const queryClient=new QueryClient({defaultOptions:{queries:{retry:1,refetchOnWindowFocus:false}}});
const noop=()=>{};const noAudio=()=>null;const emptyProfile={nome:'Visitante',email:'',cpf:'',whatsapp:'',sexo:'',estado:'',cidade:'',setor:'',data_nascimento:'',avatar_url:'/avatars/usr-default.png'};
const allowed=(s:unknown)=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s);
const names:Record<string,string[]>={dominantColor:['--player-dominant-color','--player-live-accent','--ott-accent','--player-watch-topbar-accent','--player-watch-scrubber','--player-watch-music-accent'],badgeBg:['--player-home-badge-bg','--player-live-badge-bg','--player-catalog-badge-bg'],badgeText:['--player-home-badge-text','--player-live-badge-text','--player-catalog-badge-text'],buttonBg:['--player-login-button-bg','--player-live-control-bg','--player-catalog-play-bg'],buttonText:['--player-login-button-text','--player-live-control-text','--player-catalog-play-text'],buttonIcon:['--player-live-control-icon']};
type Station={name:string;logo:string;channels:any[];program?:any;track?:{musica:string;artista:string;capa?:string}};
const notify=(type:string)=>parent.postMessage({type},location.origin);
class PreviewBoundary extends Component<{children:ReactNode},{failed:boolean}>{state={failed:false};static getDerivedStateFromError(){return {failed:true};}componentDidCatch(error:Error){console.error('[Nexo preview]',error);notify('nexo-color-preview-error');}render(){return this.state.failed?<div role="alert" style={{color:'#fff',padding:24}}>Não foi possível montar a prévia.</div>:this.props.children;}}
function Screen({screen,data}:{screen:string;data:{colors:Record<string,string>;station:Station}}){
 const radioName=data.station.name||'Nexo Player',logo=data.station.logo||null;
 const channels=(Array.isArray(data.station.channels)?data.station.channels:[]).map(({id,name,type,cover_url,logo_url})=>({id,name,type,cover_url,logo_url}));
 const audio=channels.find(c=>c.type==='audio_live'||c.type==='audio');const cover=data.station.track?.capa||audio?.cover_url||logo||undefined;const program=data.station.program;const track=data.station.track;
 useEffect(()=>{const timer=window.setTimeout(()=>{const root=document.querySelector(screen==='profiles'?'.ott-profiles':screen==='audio'?'.ott-audio .ott-audio-stage':'.ott-home .ott-home-rail');if(root&&root.getBoundingClientRect().width>0&&root.getBoundingClientRect().height>0)notify('nexo-color-preview-rendered');else notify('nexo-color-preview-error');},150);return()=>clearTimeout(timer);},[screen]);
 if(screen==='profiles')return <OttProfiles presentationOnly authenticated={false} profile={emptyProfile} profiles={[]} avatars={[]} logo={logo} radioName={radioName} accent={data.colors.dominantColor} onContinue={noop} onSwitch={noop} onSave={async()=>false} onAdd={async()=>{}} onUpdateSub={async()=>{}} onDeleteSub={async()=>{}} onLogin={noop} onLogout={async()=>{}}/>;
 if(screen==='audio')return <OttWatch radioUserId={null} audioMedia={noAudio} video={false} playing={true} buffering={false} muted={true} title={track?.musica||audio?.name||'Canal de áudio'} subtitle={track?.artista||radioName} radioName={radioName} logo={logo} cover={cover} musicTitle={track?.musica} musicArtist={track?.artista} currentProgram={program} programs={program?[program]:[]} programKey={program?.id} channelKey={audio?.id||'preview'} guest liked={false} onPlay={noop} onMute={noop} onLike={noop} onBack={noop} onChannel={noop} onProfile={noop}/>;
 return <OttHome radioUserId={null} authenticated={false} channels={channels} programs={program?[program]:[]} currentProgramId={program?.id} program={program?.nome} nowPlaying={track||null} radioName={radioName} logo={logo} profileName="Visitante" onProfile={noop} onPlay={noop} onCatalog={noop}/>;
}
export default function PlayerPreviewPage(){
 const [data,setData]=useState<{colors:Record<string,string>;station:Station}|null>(null);
 useEffect(()=>{const listener=(e:MessageEvent)=>{if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='nexo-color-preview')return;setData({colors:e.data.colors||{},station:e.data.station||{name:'',logo:'',channels:[]}});};window.addEventListener('message',listener);notify('nexo-color-preview-ready');return()=>window.removeEventListener('message',listener);},[]);
 useLayoutEffect(()=>{if(!data)return;for(const [key,vars] of Object.entries(names)){const value=data.colors[key];if(allowed(value))for(const name of vars)document.documentElement.style.setProperty(name,value);}},[data]);
 const screen=new URLSearchParams(location.search).get('screen')||'home';
 if(!data)return <div role="status" style={{color:'#fff',padding:24}}>Carregando prévia…</div>;
 return <PreviewBoundary><BrowserRouter><QueryClientProvider client={queryClient}><TooltipProvider><Screen screen={screen} data={data}/></TooltipProvider></QueryClientProvider></BrowserRouter></PreviewBoundary>;
}
