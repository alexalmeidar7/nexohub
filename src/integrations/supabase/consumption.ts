type Counters = {
  requests: number;
  errors: number;
  bytesDeclared: number;
  responsesWithoutLength: number;
  cacheHits: number;
  joinedRequests: number;
};

const counters = new Map<string, Counters>();
const startedAt = Date.now();
const webChatRepairs = { compared: 0, changedWithoutSignal: 0 };

export function recordWebChatRepair(changed: boolean) {
  webChatRepairs.compared++;
  if (changed) webChatRepairs.changedWithoutSignal++;
}
const realtime = {
  dashboard: { sent: 0, received: 0, connections: 0, reconnects: 0 },
  player: { sent: 0, received: 0, connections: 0, reconnects: 0 },
};

export function realtimeConsumptionLogger(client: keyof typeof realtime) {
  const count = realtime[client];
  return (kind: string, message: string) => {
    if (kind === "push") count.sent++;
    else if (kind === "receive") count.received++;
    else if (kind === "transport" && message.startsWith("connected to ")) {
      if (count.connections++) count.reconnects++;
    }
  };
}

function recordFor(route: string) {
  const key = counters.has(route) || counters.size < 100 ? route : "other";
  let record = counters.get(key);
  if (!record) {
    record = { requests: 0, errors: 0, bytesDeclared: 0, responsesWithoutLength: 0, cacheHits: 0, joinedRequests: 0 };
    counters.set(key, record);
  }
  return record;
}

export function consumptionSnapshot() {
  return { startedAt, capturedAt: Date.now(), routes: Object.fromEntries([...counters].map(([key, value]) => [key, { ...value }])),
    realtime: { dashboard: { ...realtime.dashboard }, player: { ...realtime.player } },
    webChatRepairs: { ...webChatRepairs } };
}

if (typeof window !== "undefined") {
  window.addEventListener("nexohub:consumption-request", async () => {
    const nativeDownloads = await window.houseMixDesktop?.getNativeConsumption?.().catch(() => null);
    window.dispatchEvent(new CustomEvent("nexohub:consumption-snapshot", {
      detail: { ...consumptionSnapshot(), nativeDownloads: nativeDownloads ?? null },
    }));
  });
}

export function recordLocalReuse(resource: string, joined: boolean) {
  const route = resource.includes("/storage/v1/") ? "storage/v1" : resource.split("/").filter(Boolean).slice(-3).join("/");
  const record = recordFor(route);
  if (joined) record.joinedRequests++;
  else record.cacheHits++;
}

export async function measuredSupabaseFetch(input: RequestInfo | URL, init?: RequestInit) {
  let url: URL;
  try {
    url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, globalThis.location?.href);
  } catch {
    return fetch(input, init);
  }
  const [service, version, route, procedure] = url.pathname.split("/").filter(Boolean);
  if (version !== "v1" || !["rest", "auth", "functions", "storage"].includes(service)) return fetch(input, init);
  // Keep only endpoint names. Paths within buckets, queries and credentials are excluded.
  const endpoint = /^(rest|functions)$/.test(service) && /^[a-z][a-z0-9_-]{0,79}$/.test(route || "") ? route : null;
  const rpc = service === "rest" && route === "rpc" && /^[a-z][a-z0-9_-]{0,79}$/.test(procedure || "")
    ? `rest/v1/rpc/${procedure}` : null;
  const metric = recordFor(rpc ?? (endpoint ? `${service}/v1/${endpoint}` : `${service}/v1`));
  metric.requests++;
  try {
    const response = await fetch(input, init);
    if (!response.ok) metric.errors++;
    const length = response.headers.get("content-length");
    if (length && /^\d+$/.test(length)) metric.bytesDeclared += Number(length);
    else metric.responsesWithoutLength++;
    return response;
  } catch (error) {
    metric.errors++;
    throw error;
  }
}
