import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { listenerImageMime } from "./listener-votes.mjs";

const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const votePath = new RegExp(`^/v1/stations/([a-z0-9][a-z0-9-]{1,62})/activities/(${uuid})/votes$`);
const pairPath = /^\/v1\/stations\/([a-z0-9][a-z0-9-]{1,62})\/listeners\/pair$/;
const pollPath = /^\/v1\/stations\/([a-z0-9][a-z0-9-]{1,62})\/listeners\/active-(poll|battle|quiz)$/;
const quizResultPath = new RegExp(`^/v1/stations/([a-z0-9][a-z0-9-]{1,62})/listeners/quiz-results/(${uuid})$`);
const coverPath = new RegExp(`^/v1/stations/([a-z0-9][a-z0-9-]{1,62})/listeners/(active-poll/cover|active-battle/media|quiz-results/${uuid}/media)/([a-f0-9]{64})$`);
const operation = new RegExp(`^${uuid}$`);
const bearer = /^Bearer [A-Za-z0-9_-]{43}$/;

export function listenerUpstreams(value) {
  const upstreams = new Map();
  if (value === undefined) return upstreams;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("invalid_listener_upstreams");
  for (const [plan, address] of Object.entries(value)) {
    if (!["A", "B", "C"].includes(plan) || typeof address !== "string") throw Error("invalid_listener_upstreams");
    const url = new URL(address);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
        url.search || url.hash) throw Error("invalid_listener_upstreams");
    upstreams.set(plan, url.origin);
  }
  return upstreams;
}

export async function forwardListenerCover(req, res, stations, send, request = fetch) {
  const match = coverPath.exec(req.url ?? "");
  if (!match) return false;
  const [, slug, path, sha] = match;
  const station = stations.get(slug);
  if (!station || req.method !== "GET") { send(404, {error:"not_found"}); return true; }
  const {plan, epoch} = station.current;
  const origin = station.voteUpstreams.get(plan);
  if (!origin || station.busy || station.votesInFlight >= 8) {
    send(503, {error:"listener_poll_unavailable"});
    return true;
  }
  station.votesInFlight++;
  try {
    const result = await request(new URL("/v1/listeners/"+path+"/"+sha, origin), {
      redirect:"error", signal:AbortSignal.timeout(5000),
      headers:{"x-housemix-vote-tenant":station.tenantId,"x-housemix-vote-epoch":epoch,"x-housemix-vote-plan":plan},
    });
    const mime = result.headers.get("content-type") ?? "";
    if (result.status !== 200 || !result.body || !listenerImageMime.test(mime) ||
        station.busy || station.current.epoch !== epoch) {
      await result.body?.cancel();
      send(result.status === 404 ? 404 : 503, {error:"listener_poll_unavailable"});
    } else {
      res.writeHead(200, {"Content-Type":mime,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
      await pipeline(Readable.fromWeb(result.body), res);
    }
  } catch {
    if (res.headersSent) res.destroy();
    else send(503, {error:"listener_poll_unavailable"});
  } finally {
    station.votesInFlight--;
  }
  return true;
}

export async function forwardListenerVote(req, stations, readBody, send, request = fetch) {
  const pairing = pairPath.exec(req.url ?? "");
  const poll = pollPath.exec(req.url ?? "");
  const result = quizResultPath.exec(req.url ?? "");
  const reading = poll || result;
  const match = pairing ?? reading ?? votePath.exec(req.url ?? "");
  if (!match) return false;
  const [, slug, activityId] = match;
  const station = stations.get(slug);
  if (!station || req.method !== (reading?"GET":"POST")) { send(404, {error:"not_found"}); return true; }
  const authorization = req.headers.authorization;
  if (!pairing && !reading && (typeof authorization !== "string" || !bearer.test(authorization))) {
    send(401, {error:"invalid_listener_credentials"});
    return true;
  }
  const { plan, epoch } = station.current;
  const origin = station.voteUpstreams.get(plan);
  if (!origin || station.busy || station.votesInFlight >= 8) {
    send(503, {error:"listener_vote_unavailable"});
    return true;
  }
  station.votesInFlight++;
  try {
    const vote = reading?null:await readBody(req);
    if (!reading && (pairing ? typeof vote?.assertion !== "string" || vote.assertion.length>450
      : typeof vote?.operationId !== "string" || !operation.test(vote.operationId) ||
        !Number.isInteger(vote.choice) || vote.choice < 0 || vote.choice > 9)) {
      send(400, {error:"invalid_vote"});
      return true;
    }
    const endpoint = pairing ? "/v1/listeners/pair" : poll?"/v1/listeners/active-"+poll[2]:
      result?"/v1/listeners/quiz-results/"+result[2]:`/v1/listeners/activities/${activityId}/votes`;
    const response = await request(new URL(endpoint, origin), {
      method:req.method, redirect:"error", signal:AbortSignal.timeout(5000),
      headers:{...(!pairing&&typeof authorization==="string"&&bearer.test(authorization)?{authorization}:{}),
        "content-type":"application/json","x-housemix-vote-tenant":station.tenantId,
        "x-housemix-vote-epoch":epoch,"x-housemix-vote-plan":plan},
      body:reading?undefined:JSON.stringify(pairing?{assertion:vote.assertion}:{operationId:vote.operationId,choice:vote.choice}),
    });
    if (response.status === 401 || response.status === 409) send(response.status, {error:response.status === 401
      ? "invalid_listener_credentials" : "listener_vote_conflict"});
    else if (response.status === 200 || response.status === 201) {
      if (station.current.epoch !== epoch) send(503,{error:"listener_vote_unavailable"});
      else if(reading){
        const data=await response.json();
        const field=poll?poll[2]:"result";
        if(station.busy||station.current.epoch!==epoch)send(503,{error:"listener_poll_unavailable"});
        else send(200,{[field]:data[field],userId:station.ownerId});
      } else if(pairing){
        const credential=await response.json();
        if (station.current.epoch !== epoch || typeof credential?.token !== "string" ||
            !/^[A-Za-z0-9_-]{43}$/.test(credential.token) || typeof credential.expiresAt!=="string" ||
            !Number.isFinite(Date.parse(credential.expiresAt))) send(503,{error:"listener_vote_unavailable"});
        else send(200,{token:credential.token,expiresAt:credential.expiresAt});
      } else send(response.status,{activityId,choice:vote.choice});
    } else send(503,{error:"listener_vote_unavailable"});
    void response.body?.cancel().catch(() => {});
  } catch {
    send(503, {error:"listener_vote_unavailable"});
  } finally {
    station.votesInFlight--;
  }
  return true;
}

