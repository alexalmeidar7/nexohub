import type {LocalProgramsRequest} from "@/hooks/useLocalCommercial";
import { useCallback, useEffect, useState } from "react";
import LocalInteractivity,{type ActivityKind} from "./LocalInteractivity";

type Bridge = NonNullable<NonNullable<Window["houseMixDesktop"]>["localPrograms"]>;

export default function LocalInteractivityPanel({ bridge, primary,kind }: { bridge: Bridge; primary: boolean;kind?:ActivityKind }) {
  const [role, setRole] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void bridge("operator-session").then(result => {
      const matched = (result as { user?: { role?: string } } | null)?.user?.role;
      if (!matched || !["owner", "admin", "operator", "viewer"].includes(matched)) throw Error("invalid_local_role");
      if (active) setRole(!primary && (matched === "owner" || matched === "admin") ? "operator" : matched);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [bridge, primary]);
  const request = useCallback((method: "GET" | "POST" | "PUT", path: string, body?: unknown) =>
    bridge("interactivity", { method, path, body }), [bridge]);
  const history=useCallback((after?:string)=>bridge("interactivity-history",{kind,after}),[bridge,kind]);
  if (failed) return <p role="alert">Sessão local de interatividade indisponível.</p>;
  if (!role) return <p role="status">Validando sessão local…</p>;
  return <LocalInteractivity key={kind??"all"} request={request} role={role} kind={kind} history={kind?history:undefined} mediaRequest={(bridge as LocalProgramsRequest).mediaBlob?bridge:undefined}/>;
}
