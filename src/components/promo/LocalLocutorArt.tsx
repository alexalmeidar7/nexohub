import { useEffect, useState } from "react";
import type { LocalLocutorRequest } from "@/lib/localLocutor";
import LocutorArt from "./LocutorArt";

export default function LocalLocutorArt({ request, src, alt, className, fallback }: {
  request: LocalLocutorRequest; src: string; alt: string; className?: string; fallback?: string;
}) {
  const hash = /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(src)?.[1];
  const [image, setImage] = useState<{ hash: string; url: string }>();
  useEffect(() => {
    if (!hash) return;
    let active = true;
    void request("media", hash).then(value => {
      if (active && typeof value === "string" && /^data:image\/(png|jpeg|gif|webp|avif);base64,/.test(value)) {
        setImage({ hash, url: value });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [hash, request]);
  return image?.hash === hash && image
    ? <LocutorArt src={image.url} alt={alt} className={className} fallback={fallback ?? ""}/>
    : <span className={className}>{fallback}</span>;
}
