// The public pages a screen reads (news, forecast, free photos), asked by the House Mix Online: the browser cannot open
// other sites, so the station's computer does. Only public addresses, never a machine of the station's network.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import feedModule from "../../../desktop/ticker-feed.cjs";
const { createTickerFeed, pageUrl } = feedModule;
const inside = address => { const v4 = address.replace(/^::ffff:/i, ""); return isIP(v4) === 4 ? /^(?:0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\.|^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^(?:22[4-9]|2[3-5]\d)\./.test(v4) : /^(?:::1?$|f[cd]|fe[89ab])/i.test(address); };
export async function publicAddress(value, find = lookup) {
  const url = pageUrl(value);
  if (!url) return false;
  try { const list = await find(new URL(url).hostname, { all: true }); return list.length > 0 && !list.some(item => inside(item.address)); } catch { return false; }
}
export function registerFeedRoute(app, authenticateDevice, resolveSession, { feed = null, find = lookup } = {}) {
  // Every address is checked again on each redirect.
  const guarded = feed ?? createTickerFeed({ fetch: async (url, options = {}) => {
    let address = String(url);
    for (let hop = 0; hop < 6; hop++) {
      if (!await publicAddress(address, find)) throw Error("invalid_page_url");
      const response = await fetch(address, { ...options, redirect: "manual" });
      const next = response.status >= 300 && response.status < 400 && response.headers.get("location");
      if (!next || options.redirect === "manual") return response;
      address = new URL(next, address).href;
    }
    throw Error("too_many_redirects");
  } });
  app.post("/v1/programs/feed", authenticateDevice, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!await resolveSession(req)) return res.status(401).json({ error: "invalid_local_session" });
      const { kind, value } = req.body ?? {};
      if (!["quotes", "rss", "weather", "page", "image", "photos"].includes(kind)) return res.status(400).json({ error: "invalid_ticker_feed" });
      const answer = await guarded[kind](value);
      return res.json(answer?.bytes ? { ...answer, bytes: Buffer.from(answer.bytes).toString("base64") } : answer);
    } catch { return res.json({ ok: false, error: "feed_unavailable" }); }
  });
}
