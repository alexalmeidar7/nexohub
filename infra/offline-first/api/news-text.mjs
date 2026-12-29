// "Melhorar texto" of a news item: the station asks Nexo's site, which keeps the key of the AI and the daily limit.
// Only the text of the news leaves the station. The answer is a suggestion: the person chooses.
import { askMaster } from "./master-sync.mjs";
const text = (value, max) => typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "";
const between = (value, fallback) => Number.isInteger(value) && value >= 20 && value <= 300 ? value : fallback;
const refusal = answer => { const reason = answer?.value?.erro; return reason === "limite_de_hoje" ? "limit" : reason === "ia_sem_chave" ? "off" : !answer || answer.status === 401 || answer.status === 403 ? "station" : "unavailable"; };
export function registerNewsText(app, db, authenticateDevice, resolveSession, options = {}) {
  app.post("/v1/programs/news-text", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!await resolveSession(req)) return res.status(401).json({ error: "invalid_local_session" });
      // Several news of the same script in one request: it counts once in the limit of the day.
      if (Array.isArray(req.body?.items)) {
        const items = req.body.items.slice(0, 10).map(item => ({ titulo: text(item?.title, 400), texto: text(item?.text, 2500) }));
        if (!items.length || items.some(item => !item.titulo)) return res.status(400).json({ error: "news_text_empty" });
        const answer = await askMaster(db, req.device.tenant_id, "manchetes", { itens: items, limite_longa: 90, limite_subtitulo: between(req.body?.subtitleLimit, 120) }, options), rows = answer?.value?.itens;
        if (answer?.status === 200 && Array.isArray(rows) && rows.length === items.length) return res.json({ items: rows.map(row => ({ short: text(row?.curta, 200), subtitle: text(row?.subtitulo, 300), long: text(row?.longa, 300), photo: text(row?.foto, 80) })) });
        return res.json({ items: [], reason: refusal(answer) });
      }
      // Auto Pauta: the whole news rewritten for the radio, two at most in each request.
      if (Array.isArray(req.body?.articles)) {
        const articles = req.body.articles.slice(0, 2).map(item => ({ titulo: text(item?.title, 400), texto: text(item?.text, 7000), fonte: text(item?.source, 80) }));
        if (!articles.length || articles.some(item => !item.titulo || item.texto.length < 80)) return res.status(400).json({ error: "news_text_empty" });
        const answer = await askMaster(db, req.device.tenant_id, "materias", { itens: articles, limite_longa: 90, limite_subtitulo: between(req.body?.subtitleLimit, 120) }, options), rows = answer?.value?.itens;
        if (answer?.status === 200 && Array.isArray(rows) && rows.length === articles.length) return res.json({ articles: rows.map(row => ({ short: text(row?.curta, 200), subtitle: text(row?.subtitulo, 300), long: text(row?.longa, 300), photo: text(row?.foto, 80), summary: text(row?.resumo, 600), body: text(row?.materia, 6000), caption: text(row?.legenda, 1500) })) });
        return res.json({ articles: [], reason: refusal(answer) });
      }
      const body = { titulo: text(req.body?.title, 400), texto: text(req.body?.text, 9000), limite_tarja: between(req.body?.titleLimit, 90), limite_subtitulo: between(req.body?.subtitleLimit, 120) };
      if ((body.titulo + body.texto).length < 20) return res.status(400).json({ error: "news_text_empty" });
      const answer = await askMaster(db, req.device.tenant_id, "noticia", body, options);
      const options3 = Array.isArray(answer?.value?.opcoes) ? answer.value.opcoes.map(row => ({ title: text(row?.tarja, 300), subtitle: text(row?.subtitulo, 300) })).filter(row => row.title).slice(0, 3) : [];
      if (answer?.status === 200 && options3.length) return res.json({ options: options3 });
      return res.json({ options: [], reason: refusal(answer) });
    } catch { return res.json({ options: [], items: [], articles: [], reason: "offline" }); }
  });
}
