const el=id=>document.getElementById(id),val=id=>el(id).value;
const message=text=>el("status").textContent=text;
let head,timer;
function lock(){
  clearTimeout(timer);head=null;
  el("changes").hidden=true;el("subject").replaceChildren();
  for(const key of ["email","password","secret","until","summary"])el(key).value="";
  el("summary").textContent="";
  message("");
}
function show(){
  const kind=val("action"),license=kind==="license",create=kind==="create";
  const current=license?head.license:head.accounts.find(a=>a.subject===val("subject"));
  for(const [key,visible] of Object.entries({subject:!license&&!create,email:create,password:create||kind==="reset",
    role:create||kind==="permissions",enabled:license,until:license}))el(key).parentElement.hidden=!visible;
  el("password").value="";
  el("role").value=create?"viewer":current?.role??"viewer";
  el("enabled").checked=current?.enabled??true;
  const date=current?.until&&new Date(current.until);
  el("until").value=date?new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,19):"";
  el("modules").hidden=!license&&!create&&kind!=="permissions";
  for(const box of document.querySelectorAll("#modules input"))box.checked=!create&&!!current?.modules?.includes(box.value);
  el("issue").disabled=(!license&&!create&&!current)||(!license&&!head.revision);
}
async function execute(action){
  const args={action,tenant:val("station"),account:val("account"),secret:val("secret")};
  el("secret").value="";
  if(action==="issue"){
    const kind=val("action"),change={kind};
    if(kind!=="license"&&kind!=="create")change.subject=val("subject");
    if(kind==="create")change.email=val("email");
    if(["create","reset"].includes(kind))change.password=val("password");
    el("password").value="";
    if(["create","permissions"].includes(kind))change.role=val("role");
    if(!el("modules").hidden)change.modules=Array.from(document.querySelectorAll("#modules input:checked"),box=>box.value);
    if(kind==="license")Object.assign(change,{enabled:el("enabled").checked,until:val("until")?new Date(val("until")).toISOString():null});
    Object.assign(args,{change,digest:head.digest,revision:head.revision});
  }
  lock();
  el("identity").disabled=true;
  try{
    const result=await window.central(args);
    if(result.error)throw Error();
    if(result.cancelled)return message("Operação cancelada.");
    if(action==="issue")return message("Revisão "+result.revision+" emitida. A aplicação na emissora precisa ser confirmada.");
    head=result;
    for(const a of head.accounts)el("subject").add(new Option((a.email||a.subject)+(a.blocked?" · bloqueado":""),a.subject));
    el("summary").textContent="Revisão emitida "+head.revision+" · "+head.accounts.length+" usuários no diário";
    el("action").value="license";show();el("changes").hidden=false;
    timer=setTimeout(lock,120000);
  }catch{message("Confira as credenciais, a revisão e a disponibilidade do diário. Consulte novamente antes de emitir.")}
  finally{el("identity").disabled=false}
}
el("station").onchange=el("account").oninput=el("lock").onclick=lock;
el("action").onchange=el("subject").onchange=show;
el("load").onclick=()=>execute("directory");
el("issue").onclick=()=>execute("issue");
window.central({action:"list"}).then(({stations,modules})=>{
  for(const s of stations)el("station").add(new Option(s.name,s.tenant));
  for(const name of modules){
    const label=document.createElement("label"),box=document.createElement("input");
    box.type="checkbox";box.value=name;label.append(box,name);el("modules").append(label);
  }
}).catch(()=>message("Cadastro central indisponível neste computador."));
