import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** What changes on screen leaves before the new one comes in: the last content stays while its exit plays. */
export function Swap({ id, children, className = "", ms = 620 }: { id: string; children: ReactNode; className?: string; ms?: number }) {
  const last = useRef({ id, node: children }), count = useRef(0), [gone, setGone] = useState<{ n: number; node: ReactNode } | null>(null);
  useLayoutEffect(() => {
    if (last.current.id !== id) setGone({ n: ++count.current, node: last.current.node });
    last.current = { id, node: children };
  });
  useEffect(() => { if (!gone) return; const timer = window.setTimeout(() => setGone(null), ms); return () => window.clearTimeout(timer); }, [gone, ms]);
  return <div className={"vb-swap " + className}>
    {gone && <div key={"out" + gone.n} className="vb-out" aria-hidden>{gone.node}</div>}
    <div key={"in" + id} className="vb-in" data-first={count.current === 0 && !gone || undefined}>{children}</div>
  </div>;
}
