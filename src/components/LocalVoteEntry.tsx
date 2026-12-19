import {useState} from "react";
import {MemoryRouter} from "react-router-dom";
import {guestVoteToken,localListenerBase,redeemLocalInvite} from "@/lib/localListenerPoll";
import OttInteractivity from "./player/tv/OttInteractivity";

export default function LocalVoteEntry({slug}:{slug:string}){
  const scope="housemix-guest-owner:"+slug;
  const [owner,setOwner]=useState(()=>{
    try {
      const id=sessionStorage.getItem(scope);
      return id&&guestVoteToken(slug,id)?id:null;
    }catch{return null;}
  });
  const [page,setPage]=useState<"poll"|"battle"|"quiz">("poll");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  if(!localListenerBase(slug))return <p>Emissora não habilitada para votação local.</p>;
  return <main className="min-h-screen bg-slate-950 text-white p-6">
    <h1 className="text-xl font-semibold mb-6">Votação · {slug}</h1>
    {owner?<MemoryRouter>
      <nav className="flex flex-wrap gap-4 mb-6">
        <button onClick={()=>setPage("poll")}>Enquete</button>
        <button onClick={()=>setPage("battle")}>Batalha</button>
        <button onClick={()=>setPage("quiz")}>Quiz</button>
        <button onClick={()=>{
          sessionStorage.removeItem(scope);
          sessionStorage.removeItem("housemix-guest:"+slug+":"+owner);
          setOwner(null);
        }}>Sair deste dispositivo</button>
      </nav>
      <OttInteractivity key={page} page={page} owner={owner} stationSlug={slug} title={slug}/>
    </MemoryRouter>:<form className="grid max-w-md gap-4" onSubmit={async event=>{
      event.preventDefault();
      if(busy)return;
      const form=event.currentTarget;
      const invite=String(new FormData(form).get("invite")).trim();
      form.reset();setBusy(true);setError(false);
      try{
        const id=JSON.parse(atob(invite.split(".")[0].replace(/-/g,"+").replace(/_/g,"/"))).owner;
        if(typeof id!=="string"||!/^[a-f0-9-]{36}$/.test(id))throw Error();
        await redeemLocalInvite(slug,id,invite);
        sessionStorage.setItem(scope,id);
        setOwner(id);
      }catch{setError(true);}finally{setBusy(false);}
    }}>
      <label>Convite da emissora<input className="block w-full text-black p-2" name="invite" type="password" required maxLength={450} autoComplete="off"/></label>
      <button disabled={busy} className="rounded bg-blue-700 p-3">Parear para votar</button>
      {error&&<p role="alert">Não foi possível validar o convite. Confira a emissora e solicite um novo convite.</p>}
    </form>}
  </main>;
}
