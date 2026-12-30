const { createHash } = require("node:crypto");
const { privateProgramTls, pinnedProgramFetch } = require("./local-program-tls.cjs");
const { discoverLocalServer, lastDiscoveredServer, privateAddress } = require("./lan-discovery.cjs");
const discoveryErrors = new Set(["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT", "ABORT_ERR"]);
const neverSent = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"]);
const commercialDomains = new Set(["citations", "promotions", "campaigns", "ads-categories",
  "presenters", "clients", "agenda", "blitz", "promo-screen", "broadcast", "studio-web", "studio-images", "teleprompters",
  "vmix-connections", "vmix-buttons", "vmix-presets", "station-profile", "station-settings",
  "ouvintes", "sorteio-premios", "sorteio-sorteios", "sorteio-premio-programas",
  "audience-history", "poll-history", "battle-history", "quiz-history", "channels", "station-content"]);
const commercialDomain = value => commercialDomains.has(value);
const scriptId = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

// `remote` ({ base(), origin, onRoute? }) is for the programs that also work outside the station: when the principal is
// not in this network, the same requests go through the station's own address on the internet, and come back to the
// network by themselves when it is found again.
function createLocalProgramApi(env, fetchRequest = fetch, domain = "programs", remote = null) {
  if (!["programs", "music"].includes(domain)) throw new Error("invalid_local_domain");
  if (env.HOUSEMIX_ENABLE_LOCAL_PROGRAMS !== "true") return null;
  let origin = env.HOUSEMIX_PROGRAMS_API_URL ? new URL(env.HOUSEMIX_PROGRAMS_API_URL) : null;
  const deviceKey = env.HOUSEMIX_PROGRAMS_DEVICE_KEY;
  const owner = env.HOUSEMIX_PROGRAMS_OWNER_ID;
  const tls = remote && !origin && !env.HOUSEMIX_PROGRAMS_LAN_CERT_PEM ? null : privateProgramTls(origin, env);

  if ((origin && (!["http:", "https:"].includes(origin.protocol) || (!/^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(origin.hostname) && !tls) ||
      origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash)) ||
      !/^[a-z0-9_-]{32,256}$/i.test(deviceKey ?? "") ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(owner ?? "")) {
    throw new Error("invalid_programs_configuration");
  }
  // This computer holds the station database (principal), or writes to the principal's over the pinned network link.
  const loopback = /^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(origin?.hostname ?? "");
  const localWriterAllowed = loopback || Boolean(tls) || Boolean(remote);
  const discovery = tls && (!origin || privateAddress(origin.hostname))
    ? { ca: tls.ca, port: Number(origin ? origin.port || "443" : env.HOUSEMIX_PROGRAMS_LAN_PORT || "8787") } : null;
  if (discovery && (!Number.isInteger(discovery.port) || discovery.port < 1 || discovery.port > 65_535)) throw new Error("invalid_programs_lan_port");
  if (discovery) origin = lastDiscoveredServer(discovery) || origin;
  const internet = fetchRequest;
  if (tls) fetchRequest = pinnedProgramFetch(tls);
  // Inside or outside the station: decided by the principal answering with its own certificate, never by the address.
  let outside = false, decided = 0, deciding = null;
  const inNetwork = async () => {
    if (!discovery) return false;
    const answers = async at => { try { await fetchRequest(new URL("/health", at), { method: "GET", redirect: "error", signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
    const known = origin, [near, found] = await Promise.all([known ? answers(known) : false, discoverLocalServer(discovery)]);
    if (near) return true;
    if (!found || !await answers(found)) return false;
    origin = found; return true;
  };
  const decide = () => deciding ??= (async () => {
    const inside = await inNetwork(), before = outside;
    outside = !inside && Boolean(remote.base()); decided = inside || outside ? Date.now() : 0;
    if (before !== outside || decided) remote.onRoute?.(outside ? "internet" : inside ? "network" : "none");
  })().finally(() => { deciding = null; });
  async function route() {
    if (!remote) return false;
    if (!decided) await decide();
    else if (outside && Date.now() - decided > 30_000) { decided = Date.now(); void decide(); }
    return outside;
  }
  async function sendOutside(path, options) {
    const value = options(true);
    let response;
    try { response = await internet(new URL(path, remote.base()), { ...value, headers: { ...value.headers, origin: remote.origin } }); }
    catch (error) { decided = 0; throw error; }
    // The tunnel answers with its own page when the principal is off.
    if (response.status >= 500 && !/^application\/json/i.test(response.headers.get("content-type") ?? "")) { decided = 0; await response.body?.cancel().catch(() => {}); throw new Error("local_station_not_discovered"); }
    return response;
  }
  async function ensureOrigin() {
    if (!origin && discovery) origin = await discoverLocalServer(discovery);
    if (!origin) throw new Error("local_station_not_discovered");
  }
  async function sendWithRecovery(path, method, options) {
    if (await route()) return sendOutside(path, options);
    await ensureOrigin();
    const send = () => fetchRequest(new URL(path, origin), options());
    try {
      return await send();
    } catch (error) {
      const code = error.code ?? error.cause?.code;
      if (remote) {
        decided = 0;
        if ((method === "GET" ? discoveryErrors.has(code) || error.name === "TimeoutError" : neverSent.has(code)) && await route()) return sendOutside(path, options);
      }
      // A write is repeated only when the connection was never made (the principal changed its address).
      if (!discovery || !(method === "GET" ? discoveryErrors : neverSent).has(code)) throw error;
      const replacement = await discoverLocalServer(discovery);
      if (!replacement || replacement.href === origin.href) throw error;
      origin = replacement;
      return send();
    }
  }
  async function request(path, { method = "GET", token, body, timeoutMs = 6000 } = {}) {
    const response = await sendWithRecovery(path, method, far => ({
      method, redirect: "error", signal: AbortSignal.timeout(far ? Math.max(timeoutMs, 15_000) : timeoutMs),
      headers: {
        authorization: `Bearer ${deviceKey}`,
        ...(token ? { "x-housemix-operator-session": token } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "local_programs_unavailable");
    return result;
  }
  return {
    owner: owner.toLowerCase(),
    get serverHostname() { return origin?.hostname; },
    localWriterAllowed, loopback,
    get outside() { return outside; },
    // Any answer means the computer with the station's database was found.
    async ping() { await sendWithRecovery("/health", "GET", () => ({ method: "GET", redirect: "error", signal: AbortSignal.timeout(5000) })); return true; },
    async session(credentials) {
      const { email, password, resume, remember } = credentials ?? {};
      // The station session from the single House Mix login: a new module session, no e-mail or password asked again.
      if (typeof resume === "string") {
        if (!resume.length || resume.length > 256) throw new Error("invalid_local_session");
        const { device } = await request("/v1/me");
        if (device?.tenant_id !== owner.toLowerCase() || !["primary_server", "workstation"].includes(device.device_role)) {
          throw new Error("local_programs_device_scope_mismatch");
        }
        const logged = await request("/v1/operators/resume", { method: "POST", token: resume, body: {} });
        return { ...logged, deviceRole: device.device_role, badge: device.badge ?? null, ...(domain==="music"?{deviceLabel:device.label}:{}) };
      }
      if (typeof email !== "string" || typeof password !== "string" || email.length > 254 || password.length > 256) {
        throw new Error("invalid_local_credentials");
      }
      const { device } = await request("/v1/me");
      if (device?.tenant_id !== owner.toLowerCase() || !["primary_server", "workstation"].includes(device.device_role)) {
        throw new Error("local_programs_device_scope_mismatch");
      }
      const logged = await request("/v1/operators/login", { method: "POST", body: { email, password, ...(remember === true ? { remember } : {}) } });
      return { ...logged, deviceRole: device.device_role, badge: device.badge ?? null, ...(domain==="music"?{deviceLabel:device.label}:{}) };
    },
    renew: token => request("/v1/operators/renew", { method: "POST", token, body: {} }),
    logout: token => request("/v1/operators/logout", { method: "POST", token, body: {} }),
    // Computers of this station: the principal and its secondaries.
    computers: token => request("/v1/devices/station", { token }),
    // The forecast of this station, kept in the database for geral.xml (principal only).
    weatherSnapshot: (station, xml) => request("/v1/weather-snapshot", { method: "POST",
      body: { station, xml, observed_at: new Date().toISOString(), idempotency_key: require("node:crypto").randomUUID() } }),
    revokeComputer(token, id) {
      if (domain !== "programs" || !loopback || !scriptId(id)) throw new Error("primary_server_required");
      return request(`/v1/devices/station/${id}/revoke`, { method: "POST", token, body: {} });
    },
    // Team accesses (Locutor, Recepção…): the e-mail, the short key, what each one uses and its computers.
    team(token, value) {
      const { op, profile, modules, id } = value ?? {};
      if (domain !== "programs") throw new Error("invalid_team_request");
      if (op === "me") return request("/v1/team/me", { token });
      if (op === "link") return request("/v1/team/link", { token });
      if (op === "list") return request("/v1/team", { token });
      if (op === "computers") return request("/v1/team/computers", { token });
      if (op === "people") return request("/v1/team/people", { token });
      if (op === "person") { const { do: action, name, color, photo, place, asks } = value; return request("/v1/team/people", { method: "POST", token, body: { op: action, id, name, color, photo, place, asks } }); }
      if (op === "password" && profile === "radio") return request("/v1/team/radio/password", { method: "POST", token, body: { password: value.password, current: value.current } });
      if (op === "online") {
        if (typeof value.open !== "boolean") throw new Error("invalid_team_request");
        return request("/v1/team/online", { method: "PUT", token, body: { enabled: value.open } });
      }
      if (op === "approve" || op === "remove" || op === "refuse") {
        if (!scriptId(id)) throw new Error("invalid_team_request");
        return request(`/v1/team/devices/${id}/${op === "refuse" ? "remove" : op}`, { method: "POST", token, body: {} });
      }
      if (!/^(?:locutor|recepcao|producao|comercial|opec|vmix|player)$/.test(profile ?? "")) throw new Error("invalid_team_request");
      if (op === "password") return request(`/v1/team/${profile}/password`, { method: "POST", token, body: { password: value.password || undefined } });
      if (op === "modules" && Array.isArray(modules)) return request(`/v1/team/${profile}`, { method: "PUT", token, body: { modules } });
      throw new Error("invalid_team_request");
    },
    listOperators(token, after) {
      if (domain !== "programs" || !loopback) throw new Error("primary_server_required");
      if (after != null && (typeof after !== "string" || after.length > 160)) throw new Error("invalid_operator_cursor");
      return request("/v1/operators/manage" + (after ? "?" + new URLSearchParams({ after }) : ""), { token });
    },
    revokeOperator(token, subject) {
      if (domain !== "programs" || !loopback) throw new Error("primary_server_required");
      if (typeof subject !== "string" || !subject.length || subject.length > 160) throw new Error("invalid_operator");
      return request("/v1/operators/revoke", { method: "POST", token, body: { subject } });
    },
    inviteWorkstation(token) {
      if (domain !== "programs" || !loopback) throw Error("workstation_invite_requires_primary");
      return request("/v1/devices/workstation-invites", { method: "POST", token, body: {} });
    },
    read: token => request(`/v1/${domain}`, { token }),
    // Only the position of the last change: asked often by the separate programs.
    head(token, stream) {
      if (domain !== "programs" || !["scripts", "commercial"].includes(stream)) throw new Error("invalid_local_stream");
      return request(`/v1/programs/${stream}/head`, { token });
    },
    // Local usage panel: device-authenticated, no operator session and no cloud call.
    telemetry(value) {
      const { op, month, id, name, module, detail } = value ?? {};
      if (domain !== "programs") throw Error("invalid_telemetry_request");
      if (month != null && (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) throw Error("invalid_month");
      const query = month ? "?" + new URLSearchParams({ month }) : "";
      if (op === "dashboard") return request("/v1/telemetry/dashboard" + query);
      if (op === "errors") return request("/v1/telemetry/errors" + query);
      if (op === "report") return request("/v1/telemetry/report" + query);
      if (op === "resolve") {
        if (!scriptId(id)) throw Error("invalid_telemetry_request");
        return request(`/v1/telemetry/errors/${id}/resolve`, { method: "POST", body: {} });
      }
      if (op === "error") {
        if (typeof name !== "string" || typeof module !== "string" || name.length > 200 || module.length > 60 ||
            (detail != null && (typeof detail !== "string" || detail.length > 2000))) throw Error("invalid_telemetry_request");
        return request("/v1/telemetry/errors", { method: "POST", body: { name, module, detail } });
      }
      throw Error("invalid_telemetry_request");
    },
    operatorSession: token => request("/v1/operators/session", { token }),
    interactivity(token, value) {
      const { method, path, body } = value ?? {};
      if (domain !== "programs" || typeof path !== "string") throw Error("invalid_interactivity_request");
      const id = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
      const waitsForChanges = /^\/changes\?after=\d{1,19}&wait_ms=25000$/.test(path);
      const read = method === "GET" && (
        waitsForChanges || path === "/head" || /^\/(?:changes|chat)(?:\?after=\d{1,19})?$/.test(path) ||
        new RegExp(`^/activities(?:\\?(?:after=${id}|kind=(?:poll|battle|quiz)(?:&after=${id})?))?$`).test(path) ||
        new RegExp(`^/activities/${id}/results$`).test(path)
      );
      const write = method === "POST" && (path === "/chat" || new RegExp(`^/activities/${id}/votes$`).test(path) ||
          localWriterAllowed && new RegExp(`^/activities/${id}/import$`).test(path)) ||
        method === "PUT" && localWriterAllowed && new RegExp(`^/activities/${id}$`).test(path);
      if (!read && !write) throw Error("invalid_interactivity_request");
      if (write && (!body || typeof body !== "object" || Array.isArray(body) ||
          Buffer.byteLength(JSON.stringify(body)) > 8192)) throw Error("invalid_interactivity_request");
      return request("/v1/interactivity" + path, { method, token, body: read ? undefined : body, timeoutMs: waitsForChanges ? 32000 : 6000 });
    },
    scripts(token, after) {
      if (domain !== "programs" || (after !== undefined && !scriptId(after))) throw new Error("invalid_script_cursor");
      return request("/v1/programs/scripts" + (after ? "?after=" + after : ""), { token });
    },
    agendaScript(token, value) {
      const { program, airDate }=value??{};
      if(domain!=="programs" || typeof program!=="string" || !program.trim() || program.length>300 ||
          typeof airDate!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(airDate)) throw Error("invalid_agenda_script");
      return request("/v1/programs/scripts?"+new URLSearchParams({program,airDate}),{token});
    },
    scriptTicker(token, selected) {
      if(domain!=="programs" || (selected!==undefined && !scriptId(selected))) throw Error("invalid_script_id");
      return request("/v1/programs/scripts?"+new URLSearchParams({ticker:"1",...(selected?{selected}:{})}),{token});
    },
    teleprompter(token, value) {
      const {action,after,generation,event}=value??{};
      if(domain!=="programs")throw Error("invalid_local_domain");
      if(action==="ensure")return request("/v1/programs/teleprompter-active",{method:"POST",token,body:{}});
      if(action==="send"){
        if(!event||typeof event!=="object"||Buffer.byteLength(JSON.stringify({event:event.event,payload:event.payload}))>64*1024)
          throw Error("invalid_teleprompter_event");
        return request("/v1/programs/teleprompter-live",{method:"POST",token,body:{event:event.event,payload:event.payload}});
      }
      if(action!=="read" || ((after!==undefined || generation!==undefined) &&
          (typeof after!=="string" || !/^\d{1,12}$/.test(after) || !scriptId(generation))))throw Error("invalid_teleprompter_cursor");
      return request("/v1/programs/teleprompter-live"+(after?"?"+new URLSearchParams({after,generation}):""),{token});
    },
    async studioXml(token, kind, publish=false) {
      if(domain!=="programs" || !["broadcast","studio-images","enquete","batalha","quiz","tclock-shows","vmix-live","geral","logos"].includes(kind)) throw Error("invalid_studio_xml");
      const response=await sendWithRecovery("/v1/programs/"+kind+".xml","GET",()=>({
        method:"GET",redirect:"error",signal:AbortSignal.timeout(6000),
        headers:{authorization:"Bearer "+deviceKey,"x-housemix-operator-session":token,
          ...(publish?{"x-housemix-studio-publication":"1"}:{})},
      }));
      const length=Number(response.headers.get("content-length"));
      if(!response.ok || !/^application\/xml(?:;|$)/i.test(response.headers.get("content-type")??"") ||
          !Number.isSafeInteger(length) || length<1 || length>1_048_576){
        await response.body?.cancel().catch(()=>{});
        throw Error("studio_xml_unavailable");
      }
      const xml=await response.text();
      if(Buffer.byteLength(xml)!==length)throw Error("studio_xml_unavailable");
      return xml;
    },
    studioScene(token,id) {
      if(domain!=="programs"||!scriptId(id))throw Error("invalid_studio_scene");
      return request("/v1/programs/commercial/studio-web/"+id,{token});
    },
    // Every script with all its columns (blocks, headlines, participants), for the original script screen.
    async scriptsFull(token) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      const rows = [];
      let after, page;
      do {
        page = await request("/v1/programs/scripts-full" + (after ? `?after=${after}` : ""), { token, timeoutMs: 15000 });
        if (!Array.isArray(page.rows) || rows.length + page.rows.length > 5000 ||
            (page.next != null && (!scriptId(page.next) || page.next === after))) throw new Error("invalid_script_page");
        rows.push(...page.rows);
        after = page.next;
      } while (after);
      return { rows, canWrite: page.canWrite };
    },
    script(token, id) {
      if (domain !== "programs" || !scriptId(id)) throw new Error("invalid_script_id");
      return request(`/v1/programs/scripts/${id}`, { token });
    },
    saveScript(token, value) {
      if (domain !== "programs" || !localWriterAllowed) throw new Error("script_write_forbidden");
      const { id, expectedVersion, operationId, data } = value ?? {};
      if (!scriptId(id) || !scriptId(operationId) || !Number.isInteger(expectedVersion)) throw new Error("invalid_script_operation");
      return request(`/v1/programs/scripts/${id}`, { method: "PUT", token, body: { expectedVersion, operationId, data } });
    },
    scriptFmXml(token, value) {
      if (domain !== "programs" || !localWriterAllowed) throw new Error("script_publish_forbidden");
      const { id, version } = value ?? {};
      if (!scriptId(id) || !Number.isInteger(version) || version < 1) throw new Error("invalid_script_publication");
      return request(`/v1/programs/scripts/${id}/fm-xml`, { method: "POST", token, body: { version } });
    },
    async commercialList(token, value) {
      if (domain !== "programs" || !commercialDomain(value)) throw new Error("invalid_commercial_domain");
      let after, page;
      const rows = [];
      do {
        page = await request(`/v1/programs/commercial/${value}` + (after ? `?after=${after}` : ""), { token });
        if (!Array.isArray(page.rows) || page.rows.length > 50 || rows.length + page.rows.length > 5000 ||
            (page.next != null && (!scriptId(page.next) || page.next === after || page.next !== page.rows.at(-1)?.id))) throw new Error("invalid_commercial_page");
        rows.push(...page.rows);
        after = page.next;
      } while (after);
      return { rows, canWrite: page.canWrite, sourceCount: page.sourceCount, conflicts: page.conflicts };
    },
    commercialSave(token, value) {
      if (domain !== "programs" || !localWriterAllowed) throw new Error("commercial_write_forbidden");
      const { domain: name, id, expectedVersion, operationId, inactive, data } = value ?? {};
      if (!commercialDomain(name) || !scriptId(id) || !scriptId(operationId) || !Number.isInteger(expectedVersion) || expectedVersion < 0 || typeof inactive !== "boolean") throw new Error("invalid_commercial_operation");
      return request(`/v1/programs/commercial/${name}/${id}`, { method: "PUT", token, body: { expectedVersion, operationId, inactive, data } });
    },
    async commercialUpload(token, value) {
      if (domain !== "programs" || !localWriterAllowed) throw new Error("commercial_write_forbidden");
      const { bytes, mime, domain: catalogue } = value ?? {};
      const campaign = catalogue === "campaigns";
      const image = /^image\/(png|jpeg|gif|webp|avif)$/.test(mime ?? "");
      const campaignMedia = /^(?:audio\/(mpeg|aac|mp4)|video\/mp4)$/.test(mime ?? "");
      if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12 || bytes.byteLength > 8 * 1024 * 1024 ||
          !(image || campaign && campaignMedia)) throw new Error("invalid_commercial_media");
      const body = Buffer.from(bytes);
      const response = await sendWithRecovery("/v1/programs/commercial/media"+(campaign?"?domain=campaigns":catalogue==="programs"?"?domain=presenters":""), "POST", () => ({
        method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
        headers: { authorization: `Bearer ${deviceKey}`, "x-housemix-operator-session": token, "content-type": mime, "content-length": String(body.length) }, body,
      }));
      const result = await response.json();
      if (!response.ok || result.reference !== "/__housemix_program_media/" + createHash("sha256").update(body).digest("hex")) throw new Error(result.error || "commercial_media_integrity_failure");
      return result.reference;
    },
    distributionStatus: token => request("/v1/distribution", { token }),
    binding(token) {
      return request(`/v1/${domain}/binding`, {token});
    },
    catalog(token, { kind, offset = 0, limit = 100 } = {}) {
      if (domain !== "music" || !["known","missing","blocked"].includes(kind) ||
          !Number.isInteger(offset) || offset < 0 || offset > 9999999 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new Error("invalid_music_catalog_page");
      }
      const route = kind === "known" ? "curiosities" : kind === "blocked" ? "blocked" : "missing-curiosities";
      return request(`/v1/music/${route}?offset=${offset}&limit=${limit}`, {token});
    },
    saveBlocked(token, edit) {
      if (domain !== "music" || !localWriterAllowed) throw new Error("music_lan_read_only");
      return request("/v1/music/blocked", {method:"PUT",token,body:edit});
    },
    // Cleaning robot (Bloqueadas window): what it blocked, its doubts and what each registered word blocks.
    cleaning(token, value) {
      if (domain !== "music" || value != null && !localWriterAllowed) throw new Error("music_lan_read_only");
      return value == null ? request("/v1/music/cleaning", {token,timeoutMs:20000}) : request("/v1/music/cleaning", {method:"POST",token,body:value,timeoutMs:60000});
    },
    saveBlockedImages(token, edit) {
      if (domain !== "music" || !localWriterAllowed) throw new Error("music_lan_read_only");
      return request("/v1/music/blocked-images", {method:"PUT",token,body:edit});
    },
    showCuriosity(token, edit) {
      if (domain !== "music" || !localWriterAllowed) throw new Error("music_lan_read_only");
      return request("/v1/music/curiosity-now", {method:"PUT",token,body:edit});
    },
    importCuriosities(token, rows) {
      if (domain !== "music" || !localWriterAllowed) throw new Error("music_lan_read_only");
      return request("/v1/music/curiosities/import", {method:"POST",token,body:{rows}});
    },
    saveCuriosity(token, edit) {
      if (domain !== "music" || !localWriterAllowed) throw new Error("music_lan_read_only");
      return request("/v1/music/curiosities", {method:"PUT",token,body:edit});
    },
    commercialReport(token, campaign) {
      if (domain !== "programs" || (campaign !== undefined && !scriptId(campaign))) throw new Error("invalid_campaign_id");
      return request("/v1/programs/ads-report" + (campaign ? "?campaign="+encodeURIComponent(campaign) : ""), {token});
    },
    // Points of the presenters (vMix Control) and the texts suggested for a news item.
    vmixScores(token) { if (domain !== "programs") throw new Error("invalid_local_domain"); return request("/v1/programs/vmix-scores", {token}); },
    // The preview of one vMix Control seen by the others (vmix-view.mjs).
    vmixView(token, value) {
      if (domain !== "programs" || !scriptId(value?.actor)) throw new Error("invalid_local_domain");
      if (value.op === "read") return request("/v1/programs/vmix-view?" + new URLSearchParams({actor:value.actor,since:String(Number(value.since)||0),wait_ms:"20000"}), {token,timeoutMs:27000});
      return request("/v1/programs/vmix-view", {method:"POST",token,body:{actor:value.actor,to:value.to??null,host:value.host,name:value.name,body:value.body}});
    },
    // "Quem está no estúdio?": without a value it reads; an empty list goes back to the grid.
    presenterSwap(token, value) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      return value ? request("/v1/programs/presenter-swap", {method:"POST",token,body:{program:value.program,presenters:Array.isArray(value.presenters)?value.presenters.slice(0,6):[]}}) : request("/v1/programs/presenter-swap", {token});
    },
    // Listeners and viewers read by the principal: now, or a period for the reports.
    audience(token, value) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      return value === "live" ? request("/v1/programs/audience/live", {token,timeoutMs:15000}) :
        request("/v1/programs/audience?"+new URLSearchParams({from:String(value?.from??""),to:String(value?.to??"")}), {token,timeoutMs:20000});
    },
    vmixClicks(token, value) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      if (Array.isArray(value?.rows)) return request("/v1/programs/vmix-clicks", {method:"POST",token,body:{rows:value.rows.slice(0,100)}});
      return request("/v1/programs/vmix-clicks?"+new URLSearchParams({from:String(value?.from??""),to:String(value?.to??"")}), {token,timeoutMs:20000});
    },
    // The keyboard of the Locutor and the vMix Control that executes it, through the principal.
    vmixKeys(token, value) {
      const { action, id, button, ok, points, names, reason } = value ?? {}, base = "/v1/programs/vmix-keys";
      if (domain !== "programs") throw new Error("invalid_local_domain");
      if (action === "state") return request(base + "/state", {token});
      if (action === "next") return request(base + "?wait_ms=20000", {token,timeoutMs:27000});
      if (action === "press" && scriptId(id) && scriptId(button)) return request(base, {method:"POST",token,body:{id,button},timeoutMs:9000});
      if (action === "active" && (button === null || scriptId(button))) return request(base + "/active", {method:"POST",token,body:{button}});
      if (action === "take" && scriptId(id)) return request(`${base}/${id}/take`, {method:"POST",token,body:{}});
      if (action === "result" && scriptId(id) && typeof ok === "boolean") return request(`${base}/${id}/result`, {method:"POST",token,body:{ok,points,names,reason}});
      throw new Error("invalid_vmix_key");
    },
    // Instagram of the station, through Nexo's site (social-routes.mjs).
    social(token, value) {
      if (domain !== "programs" || !["state", "connect", "disconnect", "publish"].includes(value?.op)) throw new Error("invalid_social_request");
      return request("/v1/programs/social", {method:"POST",token,body:value,timeoutMs:value.op==="publish"?95_000:45_000});
    },
    // The public Link Bio page: what is there now, or send it again.
    linkBio(token, value) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      return value === "publish" ? request("/v1/programs/linkbio-publish", {method:"POST",token,body:{},timeoutMs:60_000}) : request("/v1/programs/linkbio-state", {token});
    },
    // The separate vMix Control: the principal sends the command, only to a vMix registered in the station.
    async vmixCommand(token, { base, path, paths } = {}) {
      if (domain !== "programs" || typeof base !== "string") throw new Error("invalid_vmix_command");
      const answer = await request("/v1/programs/vmix-command", {method:"POST",token,body:{base,path,paths},timeoutMs:Array.isArray(paths)?12_000+paths.length*4500:9000});
      return Array.isArray(paths) ? answer.results : answer.body;
    },
    newsText(token, value) { if (domain !== "programs") throw new Error("invalid_local_domain"); return request("/v1/programs/news-text", {method:"POST",token,body:value,timeoutMs:50000}); },
    blitzHistory(token) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      return request("/v1/programs/blitz-history", {token});
    },
    interactivityHistory(token, value) {
      const {kind,after} = value ?? {};
      if (domain !== "programs" || !["poll","battle","quiz"].includes(kind) ||
        (after !== undefined && !scriptId(after))) throw new Error("invalid_interactivity_history");
      return request("/v1/programs/interaction-history?"+new URLSearchParams({kind,...(after?{after}:{})}), {token});
    },
    async media(token, sha) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      if (typeof sha !== "string" || !/^[a-f0-9]{64}$/.test(sha)) throw new Error("invalid_media_reference");
      const response = await sendWithRecovery(`/v1/programs/media/${sha}`, "GET", () => ({
        method: "GET", redirect: "error", signal: AbortSignal.timeout(loopback ? 10_000 : 60_000),
        headers: { authorization: `Bearer ${deviceKey}`, "x-housemix-operator-session": token },
      }));
      const mime = response.headers.get("content-type");
      const length = response.headers.get("content-length");
      const size = Number(length);
      if (!response.ok || !/^(?:image\/(png|jpeg|gif|webp|avif)|audio\/(mpeg|aac|mp4)|video\/mp4)$/.test(mime ?? "") ||
          !/^\d+$/.test(length ?? "") || !Number.isSafeInteger(size) || size < 1 || size > 25_165_824 || !response.body) {
        await response.body?.cancel().catch(() => {});
        throw new Error("program_media_unavailable");
      }
      const reader = response.body.getReader();
      const chunks = [];
      let received = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > size) throw new Error("program_media_integrity_failure");
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      const content = Buffer.concat(chunks, received);
      if (content.length !== size || createHash("sha256").update(content).digest("hex") !== sha) {
        throw new Error("program_media_integrity_failure");
      }
      return `data:${mime};base64,${content.toString("base64")}`;
    },
    watch(token, replica, onSnapshot, onError, stream = domain) {
      if (stream !== domain && !(domain === "programs" && ["scripts", "commercial"].includes(stream))) throw new Error("invalid_local_stream");
      const headOnly = ["scripts", "commercial"].includes(stream);
      const project = state => headOnly ? { cursor: state.cursor }
        : stream === "music" ? { cursor: state.cursor, ...state.rows[0] }
          : { cursor: state.cursor, programs: state.rows };
      const { WebSocket } = require("ws");
      let socket;
      let timer;
      let stopped = false;
      let failures = 0;
      let recovery = false;
      async function connect() {
        if (stopped) return;
        try {
          const far = await route();
          if (!far && origin && discovery && failures >= 2) {
            origin = await discoverLocalServer(discovery) || origin;
          }
          if (!far) await ensureOrigin();
          if (stopped) return;
          let state = await replica.read();
          if (!state || recovery) {
            const snapshot = await request(headOnly ? `/v1/programs/${stream}/head` : `/v1/${domain}`, { token });
            if (stopped) return;
            state = await replica.installSnapshot({ cursor: snapshot.cursor, rows: headOnly ? []
              : stream === "music" ? [{ state: snapshot.state, history: snapshot.history }] : snapshot.programs });
            recovery = false;
          }
          if (stopped) return;
          const at = far ? remote.base() : origin, url = new URL(`/v1/${stream}/realtime`, at);
          url.protocol = at.protocol === "https:" ? "wss:" : "ws:";
          url.searchParams.set("after", state.cursor);
          const connection = new WebSocket(url, {
            ...(far ? { origin: remote.origin } : tls || {}),
            handshakeTimeout: far ? 15_000 : 5000,
            maxPayload: 4 * 1024 * 1024,
            headers: { authorization: `Bearer ${deviceKey}`, "x-housemix-operator-session": token },
          });
          socket = connection;
          connection.on("open", () => {
            failures = 0;
            if (!stopped) onSnapshot(project(state));
          });
          connection.on("unexpected-response", (_request, response) => {
            if (response.statusCode === 409) recovery = true;
            if (response.statusCode === 401) {
              stopped = true;
              onError("invalid_local_session");
            }
            response.resume();
            connection.terminate();
          });
          connection.on("message", async raw => {
            try {
              const message = JSON.parse(raw.toString());
              if (message.type !== stream || stopped) return;
              const receipt = await replica.applyPage(message);
              const applied = await replica.read();
              if (!stopped && connection.readyState === WebSocket.OPEN) {
                onSnapshot(project(applied));
                connection.send(JSON.stringify({ type: "ack", ...receipt }));
              }
            } catch (error) {
              if (error.message === "journal_sequence_gap") recovery = true;
              connection.terminate();
            }
          });
          connection.on("error", () => {});
          connection.once("close", (code, reason) => {
            if (remote) decided = 0;
            if (code === 1008 && reason.toString() === "snapshot required") recovery = true;
            if (code === 1008 && reason.toString() === "session revoked") {
              stopped = true;
              onError("invalid_local_session");
            }
            retry();
          });
        } catch (error) {
          if (error.message === "invalid_local_session" || error.message === "invalid_device_credentials") {
            stopped = true;
            onError("invalid_local_session");
          }
          retry();
        }
      }
      function retry() {
        if (stopped) return;
        onError("connection_lost");
        const delay = Math.min(30_000, 500 * 2 ** Math.min(failures++, 6)) + Math.random() * 250;
        timer = setTimeout(connect, delay);
        timer.unref();
      }
      void connect();
      return () => {
        stopped = true;
        clearTimeout(timer);
        socket?.terminate();
      };
    },
    write(token, operation, replay = false) {
      if (domain === "music") {
        if (!loopback) throw new Error("music_lan_read_only");
        return request(replay ? "/v1/music/replay" : "/v1/music", { method: "PUT", token, body: operation });
      }
      const { id, expected_version, operation_id, program } = operation ?? {};
      if (typeof id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
        throw new Error("invalid_program_id");
      }
      return request(`/v1/programs/${id}`, { method: "PUT", token, body: { expected_version, operation_id, program } });
    },
  };
}

module.exports = { createLocalProgramApi };
