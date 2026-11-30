import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export interface MosaicChannel {
  id: string;
  label: string;
  url: string;
}

function MosaicPreview({ channel }: { channel: MosaicChannel }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video || !/^https?:\/\//i.test(channel.url)) return;
    let disposed = false;
    let detach: (() => void) | undefined;
    if (/\.m3u8(?:$|[?#])/i.test(channel.url) && !video.canPlayType("application/vnd.apple.mpegurl")) {
      void import("hls.js").then(({ default: Hls }) => {
        if (disposed) return;
        if (!Hls.isSupported()) { setUnavailable(true); return; }
        const hls = new Hls({ capLevelToPlayerSize: true });
        detach = () => hls.destroy();
        hls.on(Hls.Events.ERROR, (_event, details) => { if (details.fatal) setUnavailable(true); });
        hls.loadSource(channel.url);
        hls.attachMedia(video);
      }).catch(() => { if (!disposed) setUnavailable(true); });
    } else {
      video.src = channel.url;
    }
    return () => {
      disposed = true;
      detach?.();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [channel.url]);
  if (/^https:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\//i.test(channel.url)) return null;
  return (
    <>
      <video ref={ref} autoPlay muted playsInline className="aspect-video w-full rounded bg-black object-contain" onError={() => setUnavailable(true)} />
      {unavailable && <span className="text-xs">Prévia indisponível</span>}
    </>
  );
}

export default function PlayerVideoMosaic({ channels, onSelect }: {
  channels: MosaicChannel[];
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (channels.length < 2) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><button type="button" className="rounded-lg bg-black/75 px-3 py-2 text-sm text-white">Mosaico</button></DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>Mosaico</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {open && channels.map((channel, index) => (
            <div key={channel.id} className="rounded-lg border p-2">
              {index < 4 && <MosaicPreview key={channel.url} channel={channel} />}
              <button type="button" className="w-full py-2 text-left font-semibold" onClick={() => { setOpen(false); onSelect(channel.id); }}>
                {channel.label}
              </button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
