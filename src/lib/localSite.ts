import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import type { createLocalTableClient, LocalTable } from "./localTableClient";

type Row = Record<string, unknown>;
type Client = ReturnType<typeof createLocalTableClient>;
type Answer = { data: unknown; error: { message: string } | null };
type Stored = { id: string; version: number; data: { kind?: string; row?: Row } };
const MEDIA = /^(?:housemix:\/\/desktop)?\/__housemix_program_media\/([a-f0-9]{64})(?:\?.*)?$/;

export const AUTO_PAUTA_ID = "5e1f0a52-9f7c-4b0e-8a65-1c1c0c9b7a10";

/** The site and WhatsApp screens keep their tables; behind them, records of the station's local database. */
export function siteTables(request: LocalProgramsRequest): Record<string, LocalTable> {
  const table = (kind: string, singletonId?: string): LocalTable => ({ singletonId, records: {
    list: async () => {
      const page = await request("commercial-list", "station-content") as { rows: Stored[] };
      if (!Array.isArray(page?.rows)) throw new Error("invalid_commercial_page");
      return page.rows.filter(row => row.data.kind === kind).map(row => ({ id: row.id, version: row.version, inactive: false, data: row.data.row ?? {} }));
    },
    save: async ({ id, expectedVersion, inactive, current, patch }) => {
      const now = new Date().toISOString(), row = { created_at: now, ...current, ...patch, updated_at: now };
      const saved = await request("commercial-save", { domain: "station-content", id, expectedVersion, operationId: crypto.randomUUID(), inactive, data: inactive ? null : { kind, row } }) as Stored;
      if (saved?.id !== id) throw new Error("Confirmação de gravação inválida.");
      return { id, version: saved.version, inactive, data: row };
    },
  } });
  return {
    site_config: table("site_config", "5e1f0a52-9f7c-4b0e-8a65-1c1c0c9b7a01"), site_deploy_config: table("site_deploy_config", "5e1f0a52-9f7c-4b0e-8a65-1c1c0c9b7a02"),
    site_noticias: table("site_noticias"), site_categorias: table("site_categorias"), site_banners: table("site_banners"), site_deploy_history: table("site_deploy_history"),
    wa_flows: table("wa_flows"), wa_contacts: table("wa_contacts"), wa_messages: table("wa_messages"), wa_broadcasts: table("wa_broadcasts"),
    // Jornalismo: the sources, the news brought by the Auto Pauta and its settings.
    custom_news_sites: table("news_sources"), auto_pauta: table("news_pauta"), auto_pauta_config: table("news_auto", AUTO_PAUTA_ID),
  };
}

const html = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const link = (value: unknown) => /^(?:https?:|mailto:|tel:|\/|#)/i.test(String(value ?? "").trim()) ? String(value).trim() : "#";
/** Same page the online House Mix published. */
export function renderSite(cfg: Row, news: Row[], banners: Row[], image: (value: unknown) => string) {
  const title = html(cfg.site_nome || "Meu Site"), desc = html(cfg.meta_description || cfg.site_descricao || "");
  const color = /^#[a-f0-9]{3,8}$/i.test(String(cfg.cor_primaria)) ? cfg.cor_primaria : "#268ffa", og = image(cfg.og_image_url || cfg.logo_url), logo = image(cfg.logo_url), icon = image(cfg.favicon_url);
  const cards = news.slice(0, 20).map(n => { const src = image(n.imagem_url); return `
    <article class="card">
      ${src ? `<img src="${html(src)}" alt="${html(n.titulo)}" loading="lazy" />` : ""}
      <div class="body"><h3>${html(n.titulo)}</h3><p>${html(n.resumo)}</p></div>
    </article>`; }).join("");
  const banner = (place: string) => banners.filter(b => b.posicao === place).map(b => { const src = image(b.image_url); return src ? `<div class="banner"><a href="${html(link(b.link_url))}"><img src="${html(src)}" alt="${html(b.nome)}" /></a></div>` : ""; }).join("");
  return `<!doctype html>
<html lang="pt-br">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${title}</title>
<meta name="description" content="${desc}" />
${cfg.meta_keywords ? `<meta name="keywords" content="${html(cfg.meta_keywords)}" />` : ""}
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${desc}" />
${og ? `<meta property="og:image" content="${html(og)}" />` : ""}
<meta property="og:type" content="website" />
<meta name="twitter:card" content="summary_large_image" />
${icon ? `<link rel="icon" href="${html(icon)}" />` : ""}
<style>
  :root{--p:${color}}
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;background:#fafafa}
  header{background:var(--p);color:#fff;padding:20px 24px;display:flex;align-items:center;gap:14px}
  header img{height:44px}
  header h1{margin:0;font-size:20px;font-weight:700}
  .banner{max-width:1200px;margin:16px auto;padding:0 16px}
  .banner img{width:100%;border-radius:10px;display:block}
  main{max-width:1200px;margin:24px auto;padding:0 16px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
  .card{background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.06)}
  .card img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block}
  .card .body{padding:12px 14px}
  .card h3{margin:0 0 6px;font-size:15px;line-height:1.3}
  .card p{margin:0;font-size:13px;color:#555;line-height:1.4}
  footer{text-align:center;padding:30px;color:#888;font-size:12px}
</style>
</head>
<body>
<header>
  ${logo ? `<img src="${html(logo)}" alt="logo" />` : ""}
  <h1>${title}</h1>
</header>
${banner("topo")}
<main>
  ${cfg.show_noticias === false ? "" : cards ? `<h2 style="margin:0 0 14px">Últimas notícias</h2><div class="grid">${cards}</div>` : "<p>Sem notícias publicadas.</p>"}
</main>
${banner("meio")}${banner("rodape")}
<footer>© ${new Date().getFullYear()} ${title} · Publicado via Nexo</footer>
</body>
</html>`;
}

/** "Testar" and "Publicar" of the Gestor de Site: this computer sends the page to the station's server. */
export async function sitePublish(local: Client, body: Row, mime: (sha: string) => Promise<string>): Promise<Answer> {
  const started = Date.now(), publish = window.houseMixDesktop?.sitePublish;
  const { data: config } = await local.from("site_deploy_config").select("*").maybeSingle() as { data: Row | null };
  if (!config?.host) return { data: { ok: false, error: "Configure o servidor primeiro." }, error: null };
  if (!publish) return { data: { ok: false, error: "A publicação só funciona no House Mix Desktop." }, error: null };
  const said = (problem: unknown) => (problem instanceof Error ? problem.message : String(problem)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
  if (body.action === "test") {
    try { return { data: await publish({ action: "test", config }), error: null }; } catch (problem) { return { data: { ok: false, error: said(problem) }, error: null }; }
  }
  const history = (row: Row) => local.from("site_deploy_history").insert({ ...row, duration_ms: Date.now() - started });
  try {
    const [site, news, banners] = await Promise.all([local.from("site_config").select("*").maybeSingle(),
      local.from("site_noticias").select("*").eq("publicado", true).order("created_at", { ascending: false }).limit(30), local.from("site_banners").select("*").eq("ativo", true)]);
    const cfg = (site.data ?? {}) as Row;
    let items = (news.data ?? []) as Row[];
    if (cfg.fonte_noticias === "roteiro") {
      const { data } = await local.from("roteiros").select("*").ilike("tipo_programa", "%jornal%").order("created_at", { ascending: false }).limit(1);
      const script = ((data ?? []) as Row[])[0];
      items = script ? String(script.tickertitulos || script.conteudo_html || "").replace(/<[^>]+>/g, "\n").split(/\n|\\n/).map(line => line.trim()).filter(line => line.length > 30 && line.length < 180).slice(0, 20).map(titulo => ({ titulo })) : [];
    }
    const images = new Map<string, string>(), values = [cfg.og_image_url, cfg.logo_url, cfg.favicon_url, ...items.map(n => n.imagem_url), ...((banners.data ?? []) as Row[]).map(b => b.image_url)];
    for (const value of values) { const sha = MEDIA.exec(String(value ?? ""))?.[1]; if (sha && !images.has(sha)) images.set(sha, `${sha}.${await mime(sha)}`); }
    const page = renderSite(cfg, items, (banners.data ?? []) as Row[], value => { const sha = MEDIA.exec(String(value ?? ""))?.[1]; return sha ? "housemix-imagens/" + images.get(sha) : /^https?:\/\//i.test(String(value ?? "")) ? String(value) : ""; });
    const result = await publish({ action: "publish", config, html: page, images: [...images.values()] }) as Row;
    await history({ status: "success", message: `${result.files} arquivo(s) enviado(s)${result.kept ? ". A página anterior ficou guardada no servidor" : ""}`, files_count: result.files, bytes_sent: result.bytes });
    return { data: result, error: null };
  } catch (problem) {
    await history({ status: "error", message: said(problem).slice(0, 500), files_count: 0, bytes_sent: 0 });
    return { data: { ok: false, error: said(problem) }, error: null };
  }
}

const ACCOUNTS = "A conexão com as contas da Meta e do Google ainda não está disponível no modo local.";
/** Redes Sociais and WhatsApp: everything of the station opens; what needs the account of the platform says so. */
export async function accountFunction(local: Client, name: string, body: Row): Promise<Answer> {
  if (name.startsWith("whatsapp-connect") && !body.action) return { data: { ready: false, connected: false, pending_activation: false, app_id: "", config_id: "", graph_version: "", display_phone: "" }, error: null };
  if (name === "social-integrations" && body.action === "status") {
    const { data } = await local.from("programas").select("*").order("horario_inicio");
    return { data: { ready: { instagram: false, youtube: false }, connections: [], jobs: [], rules: [],
      programs: ((data ?? []) as Row[]).filter(row => row.ativo !== false).map(({ id, nome, horario_inicio, horario_fim }) => ({ id, nome, horario_inicio, horario_fim })) }, error: null };
  }
  return { data: null, error: { message: ACCOUNTS } };
}
