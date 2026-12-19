import { useEffect, useState } from "react";
import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";

// The offline renderer never dereferences a remote or caller-controlled URL.
export default function LocalCommercialImage({ reference, request, alt }: {reference: string; request: LocalProgramsRequest; alt: string}) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const hash = /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(reference)?.[1];
  useEffect(() => {
    let live = true; setSrc(undefined); setFailed(false);
    if (hash) void request("media", hash).then(value => {
      if (!live) return;
      if (typeof value === "string" && /^data:image\/(png|jpeg|gif|webp|avif);base64,/.test(value)) setSrc(value);
      else setFailed(true);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [hash, request]);
  if (!hash || failed) return <span className="p-2 text-xs text-muted-foreground">Mídia ainda não disponível localmente.</span>;
  return src ? <img src={src} alt={alt} className="w-full h-full object-cover" /> : <span className="p-2 text-xs">Carregando…</span>;
}
