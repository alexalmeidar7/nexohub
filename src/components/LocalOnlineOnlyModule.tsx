import { Link2Off } from "lucide-react";

/**
 * Plano A: a module that only works with the cloud (OAuth accounts and publishing live there).
 * It is shown explicitly instead of failing silently, and never tries to reach the network.
 */
export default function LocalOnlineOnlyModule({ title, reason, items }: { title: string; reason: string; items?: string[] }) {
  return <section role="status" aria-label={title} className="mx-auto max-w-2xl rounded-2xl border p-6 text-sm space-y-3">
    <div className="flex items-center gap-2 text-base font-semibold"><Link2Off className="h-5 w-5" aria-hidden />{title}: indisponível no Plano A</div>
    <p>{reason}</p>
    {items?.length ? <ul className="list-disc pl-5 space-y-1">{items.map(item => <li key={item}>{item}</li>)}</ul> : null}
    <p className="text-muted-foreground">Nada foi perdido: ao voltar para o modo online, o módulo abre normalmente com os dados da nuvem. As operações ao vivo seguem funcionando.</p>
  </section>;
}
