import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Operator = { subject: string; email: string; role: "owner" | "admin" | "operator" | "viewer" };
type OperatorPage = { users: Operator[]; next: string | null;
  devices?: Array<{label:string;role:string;sessions:number}> };
type Request = (operation: "operator-list" | "operator-revoke", value?: string) => Promise<unknown>;

const roles: Record<Operator["role"], string> = {
  owner: "Titular",
  admin: "Administrador",
  operator: "Operador",
  viewer: "Leitor",
};

export default function LocalOperatorManagement({ request }: { request: Request }) {
  const [page, setPage] = useState<OperatorPage | null>(null);
  const [selected, setSelected] = useState<Operator | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function load(after?: string) {
    setPending(true);
    setMessage("");
    try {
      const nextPage = await request("operator-list", after) as OperatorPage;
      setPage(current => after && current
        ? { ...current, users: [...current.users, ...nextPage.users], next: nextPage.next }
        : nextPage);
    } catch (error) {
      setPage(null);
      setMessage(String(error).includes("operator_management_required")
        ? "Entre com uma conta administrativa para gerenciar operadores."
        : "Não foi possível consultar os operadores. Verifique a sessão e a conexão local.");
    } finally {
      setPending(false);
    }
  }

  async function revoke(operator: Operator) {
    setPending(true);
    setMessage("");
    try {
      await request("operator-revoke", operator.subject);
      setPage(current => current && {
        ...current, users: current.users.filter(user => user.subject !== operator.subject),
      });
      setMessage(`Acesso revogado para ${operator.email}.`);
    } catch {
      setMessage("Não foi possível revogar o acesso. Consulte a lista para verificar o estado atual.");
    } finally {
      setSelected(null);
      setPending(false);
    }
  }

  return (
    <details className="rounded-xl border p-4">
      <summary className="cursor-pointer text-sm font-semibold">Operadores locais</summary>
      <div className="mt-3 space-y-3">
        <Button type="button" variant="outline" onClick={() => void load()} disabled={pending}>
          {page ? "Atualizar operadores" : "Consultar operadores"}
        </Button>
        {message && <p role="status" className="text-sm">{message}</p>}
        {page?.devices && <section aria-label="Dispositivos autorizados">
          <h4 className="font-semibold">Dispositivos autorizados · {page.devices.length}</h4>
          <ul className="divide-y">{page.devices.map((device,index)=>
            <li className="py-2 text-sm" key={index}>{device.label} · {({
              primary_server:"Servidor principal", standby_server:"Reserva", workstation:"Estação"
            } as Record<string,string>)[device.role] ?? device.role} · Sessões válidas {device.sessions}</li>)}</ul>
        </section>}
        {page && (
          page.users.length ? <ul className="divide-y">
            {page.users.map(user => <li key={user.subject} className="flex flex-wrap items-center gap-3 py-2 text-sm">
              <span className="mr-auto break-all">{user.email} · {roles[user.role]}</span>
              <Button type="button" size="sm" variant="outline" disabled={pending}
                aria-label={`Revogar acesso de ${user.email}`} onClick={() => setSelected(user)}>Revogar</Button>
            </li>)}
          </ul> : <p className="text-sm">Nenhum operador disponível para revogação.</p>
        )}
        {page?.next && <Button type="button" variant="outline" disabled={pending}
          onClick={() => void load(page.next!)}>Carregar mais</Button>}
      </div>
      <AlertDialog open={!!selected} onOpenChange={open => { if (!open && !pending) setSelected(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revogar acesso local?</AlertDialogTitle>
            <AlertDialogDescription>
              As sessões de {selected?.email} serão encerradas e a conta local ficará inativa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={pending || !selected}
              onClick={() => { if (selected) void revoke(selected); }}>Revogar acesso</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </details>
  );
}
