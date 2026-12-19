export function localListenerBase(slug?: string) {
  return slug && /^[a-z0-9][a-z0-9-]{1,62}$/.test(slug) &&
    String(import.meta.env.VITE_HOUSEMIX_LISTENER_STATIONS ?? "").split(",").map(value => value.trim()).includes(slug)
    ? `/housemix-gateway/v1/stations/${slug}` : null;
}

export async function redeemLocalInvite(slug:string, owner:string, assertion:string) {
  const base=localListenerBase(slug);
  if(!base||!/^([A-Za-z0-9_-]{20,400})\.[A-Za-z0-9_-]{43}$/.test(assertion))throw Error("invalid_invite");
  const raw=assertion.split(".")[0].replace(/-/g,"+").replace(/_/g,"/");
  const claims=JSON.parse(atob(raw));
  if(!claims.tenant||claims.owner!==owner||!(claims.exp*1000>Date.now()))throw Error("invalid_invite");
  const response=await fetch(base+"/listeners/pair",{method:"POST",redirect:"error",cache:"no-store",
    credentials:"omit",signal:AbortSignal.timeout(6000),headers:{"content-type":"application/json"},
    body:JSON.stringify({assertion})});
  if(!response.ok)throw Error("pairing_unavailable");
  const {token,expiresAt}=await response.json();
  if(typeof token!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(token)||!(Date.parse(expiresAt)>Date.now()))
    throw Error("invalid_credential");
  // Never set the global Player login marker from a voting-only invitation.
  sessionStorage.setItem("housemix-guest:"+slug+":"+owner,JSON.stringify({token,expiresAt}));
}

export function guestVoteToken(slug:string,owner:string) {
  try {
    const credential=JSON.parse(sessionStorage.getItem("housemix-guest:"+slug+":"+owner)??"null");
    if(credential&&/^[A-Za-z0-9_-]{43}$/.test(credential.token)&&Date.parse(credential.expiresAt)>Date.now())
      return credential.token as string;
  } catch { /* A blocked browser profile cannot retain an invitation. */ }
}

export async function readLocalListenerPoll(base: string, owner: string, token?: string, kind: "poll" | "battle" | "quiz" = "poll") {
  const response = await fetch(base + "/listeners/active-" + kind, {
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(6000),
    headers:token ? {authorization:`Bearer ${token}`} : undefined,
  });
  if (!response.ok) throw Error("listener_poll_unavailable");
  const data = await response.json();
  if (data.userId !== owner) throw Error("listener_poll_scope");
  return data[kind];
}
