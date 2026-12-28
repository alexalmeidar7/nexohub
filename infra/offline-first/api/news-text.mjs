// "Melhorar texto" of a news item: the station asks Nexo's site, which keeps the key of the AI and the daily limit.
// Only the text of the news leaves the station. The answer is a suggestion: the person chooses.
import { askMaster } from "./master-sync.mjs";
const text = (value, max) => typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "";
const between = (value, fallback) => Number.isInteger(value) && value >= 20 && value <= 300 ? value : fallback;
export function registerNewsText(app, db, authenticateDevice, resolveSession, options = {}) {
  app.post("/v1/programs/news-text", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!await resolveSession(req)) return res.status(401).json({ error: "invalid_local_session" });
      const body = { titulo: text(req.body?.title, 400), texto: text(req.body?.text, 9000), limite_tarja: between(req.body?.titleLimit, 90), limite_subtitulo: between(req.body?.subtitleLimit, 120) };
      if ((body.titulo + body.texto).length < 20) return res.status(400).json({ error: "news_text_empty" });
      const answer = await askMaster(db, req.device.tenant_id, "noticia", body, options);
      const options3 = Array.isArray(answer?.value?.opcoes) ? answer.value.opcoes.map(row => ({ title: text(row?.tarja, 300), subtitle: text(row?.subtitulo, 300) })).filter(row => row.title).slice(0, 3) : [];
      if (answer?.status === 200 && options3.length) return res.json({ options: options3 });
      const reason = answer?.value?.erro;
      return res.json({ options: [], reason: reason === "limite_de_hoje" ? "limit" : reason === "ia_sem_chave" ? "off" : !answer || answer.status === 401 || answer.status === 403 ? "station" : "unavailable" });
    } catch { return res.json({ options: [], reason: "offline" }); }
  });
}
