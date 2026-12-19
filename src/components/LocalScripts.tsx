import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";

type ScriptData = { title: string; program: string; studio: string; airDate: string; airTime: string; text: string; inactive: boolean };
export type LocalScriptOpening={id:string}|{data:ScriptData};
type Script = { id: string; version: number; data: ScriptData; images?: string[] };
type Summary = { id: string; version: number; data: Omit<ScriptData, "text"> };
type Page = { rows: Summary[]; next: string | null; canWrite: boolean };
type Request = (operation: "script-list" | "script-get" | "script-save" | "script-watch" | "script-unwatch" | "script-publish" | "media", value?: unknown) => Promise<unknown>;

function ScriptImagePreview({ images, request }: { images: string[]; request: Request }) {
  const [selected, setSelected] = useState<number>();
  const [preview, setPreview] = useState<string>();
  const [failed, setFailed] = useState(false);
  const hash = selected === undefined ? undefined : images[selected];
  useEffect(() => {
    let active = true;
    setPreview(undefined);
    setFailed(false);
    if (hash) void request("media", hash).then(url => {
      if (!active) return;
      if (typeof url === "string" && /^data:image\/(?:png|jpeg|webp|gif|avif);base64,/.test(url)) setPreview(url);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [hash, request]);

  return <div className="space-y-2">
    <label className="grid max-w-xs gap-1">Imagens do roteiro
      <select className="rounded border bg-background p-2" value={selected ?? ""} onChange={event =>
        setSelected(event.target.value === "" ? undefined : Number(event.target.value))}>
        <option value="">Selecione uma imagem</option>
        {images.map((item, index) => <option key={item} value={index}>Imagem {index + 1}</option>)}
      </select>
    </label>
    {preview && <img alt="Imagem do roteiro" src={preview} className="max-h-60 max-w-full object-contain" />}
    {failed && <p role="status">Imagem indisponível no cache local.</p>}
  </div>;
}

const fields = [
  { name: "title", label: "Título", type: "text", max: 160 },
  { name: "program", label: "Programa", type: "text", max: 160 },
  { name: "studio", label: "Estúdio", type: "text", max: 120 },
  { name: "airDate", label: "Data", type: "date", max: undefined },
  { name: "airTime", label: "Horário", type: "time", max: undefined },
] as const;

export default function LocalScripts({ request, subscribe,opening }: { request: Request; subscribe?:LocalProgramsRequest["subscribeScripts"];opening?:LocalScriptOpening }) {
  const [page, setPage] = useState<Page>();
  const [after, setAfter] = useState<string>();
  const [history, setHistory] = useState<string[]>([]);
  const [draft, setDraft] = useState<Script>(()=>opening&&"data" in opening?{id:crypto.randomUUID(),version:0,data:opening.data}:undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [connected, setConnected] = useState<boolean>();
  const pending = useRef<{ key: string; operationId: string }>();
  const committed = useRef("");
  const refreshPage = useRef(() => {});
  useEffect(()=>{
    if(opening&&"id" in opening)void open(opening.id);
  },[opening]);

  useEffect(() => {
    if(subscribe)return subscribe(snapshot=>{
      setConnected(Boolean(snapshot));
      if(snapshot)refreshPage.current();
    });
    const unsubscribe = window.houseMixDesktop?.onLocalScripts?.(snapshot => {
      setConnected(!!snapshot);
      if (snapshot) refreshPage.current();
    });
    void request("script-watch").catch(() => setConnected(false));
    return () => {
      unsubscribe?.();
      void request("script-unwatch").catch(() => {});
    };
  }, [request, subscribe]);

  useEffect(() => {
    let active = true;
    let reading = false;
    let dirty = false;
    setPage(undefined);
    setError("");
    function refresh() {
      if (!active) return;
      if (reading) { dirty = true; return; }
      reading = true;
      dirty = false;
      void request("script-list", after).then(result => {
        if (active) setPage(result as Page);
      }).catch(() => {
        if (active) setError("Não foi possível carregar os roteiros da emissora.");
      }).finally(() => {
        reading = false;
        if (dirty) refresh();
      });
    }
    refreshPage.current = refresh;
    refresh();
    return () => { active = false; };
  }, [after, request]);

  async function open(id: string) {
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const script = await request("script-get", id) as Script;
      committed.current = JSON.stringify(script.data);
      setDraft(script);
    } catch {
      setError("Não foi possível abrir este roteiro.");
    } finally {
      setBusy(false);
    }
  }

  async function save(script: Script) {
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const key = JSON.stringify(script);
      if (pending.current?.key !== key) pending.current = { key, operationId: crypto.randomUUID() };
      const value = await request("script-save", {
        id: script.id, expectedVersion: script.version, data: script.data, operationId: pending.current.operationId,
      }) as Script;
      pending.current = undefined;
      committed.current = JSON.stringify(value.data);
      setDraft({ id: value.id, version: value.version, data: value.data, images: script.images });
      setFeedback("Roteiro salvo.");
      refreshPage.current();
    } catch (problem) {
      setError(problem instanceof Error && problem.message.includes("script_version_conflict")
        ? "Outra edição foi salva. Abra o roteiro novamente para conferir a versão mais recente."
        : "Não foi possível confirmar o salvamento. Tente novamente sem alterar os campos.");
    } finally {
      setBusy(false);
    }
  }

  async function publish(script: Script) {
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const result = await request("script-publish", { id: script.id, version: script.version });
      if (subscribe) {
        const xml = (result as {xml?:unknown})?.xml;
        if(typeof xml!=="string"||!xml)throw Error("invalid_script_publication");
        const url=URL.createObjectURL(new Blob([xml],{type:"application/xml"}));
        const link=document.createElement("a");
        link.href=url;link.download="roteiro.xml";link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
        setFeedback("XML do roteiro gerado para o vMix.");
      } else setFeedback("Roteiro publicado no XML local do vMix.");
    } catch (problem) {
      setError(problem instanceof Error && problem.message.includes("script_not_ready_for_fm")
        ? "Somente roteiros ativos de FM ou do estúdio principal, com texto e data disponível, podem ser publicados."
        : "Não foi possível confirmar a publicação no vMix. Confira a versão do roteiro e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  const canWrite = page?.canWrite === true;
  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Roteiros</h2>
      {canWrite && <Button disabled={busy} onClick={() => {
        setError("");
        setFeedback("");
        setDraft({ id: crypto.randomUUID(), version: 0, data: {
          title: "", program: "", studio: "", airDate: "", airTime: "", text: "", inactive: false,
        } });
      }}>Novo roteiro</Button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {connected === false && <p role="status">Reconectando às atualizações de roteiros.</p>}
    {feedback && <p role="status">{feedback}</p>}
    {page && <ul className="space-y-2">
      {page.rows.map(({ id, data }) => <li key={id}>
        <Button variant="outline" disabled={busy} onClick={() => void open(id)}>
          {data.title} · {data.program} · {data.airDate}{data.inactive ? " · Inativo" : ""}
        </Button>
      </li>)}
      {!page.rows.length && <li>Nenhum roteiro nesta página.</li>}
    </ul>}
    {page && <div className="flex gap-2">
      {history.length > 0 && <Button variant="outline" disabled={busy} onClick={() => {
        setAfter(history.at(-1) || undefined);
        setHistory(history.slice(0, -1));
      }}>Página anterior</Button>}
      {page.next && <Button variant="outline" disabled={busy} onClick={() => {
        setHistory([...history, after || ""]);
        setAfter(page.next || undefined);
      }}>Próxima página</Button>}
    </div>}
    {draft && <form className="space-y-4" onSubmit={event => {
      event.preventDefault();
      if (canWrite && !busy) void save(draft);
    }}>
      <fieldset className="grid gap-3 md:grid-cols-2" disabled={busy || !canWrite}>
        {fields.map(({ name, label, type, max }) => <label key={name} className="grid gap-1">
          {label}
          <Input value={draft.data[name]} type={type} maxLength={max} required onChange={event =>
            setDraft({ ...draft, data: { ...draft.data, [name]: event.target.value } })} />
        </label>)}
        <label className="grid gap-1 md:col-span-2">Texto do roteiro
          <Textarea value={draft.data.text} rows={10} maxLength={8000} required onChange={event =>
            setDraft({ ...draft, data: { ...draft.data, text: event.target.value } })} />
        </label>
        <label className="flex gap-2 items-center">
          <input type="checkbox" checked={draft.data.inactive} onChange={event =>
            setDraft({ ...draft, data: { ...draft.data, inactive: event.target.checked } })} />
          Inativo
        </label>
      </fieldset>
      {!!draft.images?.length && <ScriptImagePreview key={draft.id} images={draft.images} request={request} />}
      {canWrite && <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>Salvar roteiro</Button>
        {draft.version > 0 && !draft.data.inactive && <Button type="button" variant="outline"
          disabled={busy || committed.current !== JSON.stringify(draft.data)} onClick={() => void publish(draft)}>
          Publicar no vMix
        </Button>}
      </div>}
    </form>}
  </section>;
}
