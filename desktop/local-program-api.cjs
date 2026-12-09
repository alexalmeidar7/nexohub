const { createHash } = require("node:crypto");
const { privateProgramTls, pinnedProgramFetch } = require("./local-program-tls.cjs");

function createLocalProgramApi(env, fetchRequest = fetch, domain = "programs") {
  if (!["programs", "music"].includes(domain)) throw new Error("invalid_local_domain");
  if (env.HOUSEMIX_ENABLE_LOCAL_PROGRAMS !== "true") return null;
  const origin = new URL(env.HOUSEMIX_PROGRAMS_API_URL);
  const deviceKey = env.HOUSEMIX_PROGRAMS_DEVICE_KEY;
  const owner = env.HOUSEMIX_PROGRAMS_OWNER_ID;
  const tls = privateProgramTls(origin, env);

  if (!["http:", "https:"].includes(origin.protocol) || (!/^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(origin.hostname) && !tls) ||
      origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash ||
      !/^[a-z0-9_-]{32,256}$/i.test(deviceKey ?? "") ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(owner ?? "")) {
    throw new Error("invalid_programs_configuration");
  }
  const localWriterAllowed = /^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(origin.hostname);
  if (tls) fetchRequest = pinnedProgramFetch(tls);
  async function request(route, { method = "GET", token, body } = {}) {
    const response = await fetchRequest(new URL(route, origin), {
      method, redirect: "error", signal: AbortSignal.timeout(6000),
      headers: {
        authorization: `Bearer ${deviceKey}`,
        ...(token ? { "x-housemix-operator-session": token } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "local_programs_unavailable");
    return result;
  }
  return {
    owner: owner.toLowerCase(),
    localWriterAllowed,
    async session(credentials) {
      const { email, password } = credentials ?? {};
      if (typeof email !== "string" || typeof password !== "string" || email.length > 254 || password.length > 256) {
        throw new Error("invalid_local_credentials");
      }
      const { device } = await request("/v1/me");
      if (device?.tenant_id !== owner.toLowerCase() || !["primary_server", "workstation"].includes(device.device_role)) {
        throw new Error("local_programs_device_scope_mismatch");
      }
      const logged = await request("/v1/operators/login", { method: "POST", body: { email, password } });
      return domain === "music" ? { ...logged, deviceRole: device.device_role } : logged;
    },
    renew: token => request("/v1/operators/renew", { method: "POST", token, body: {} }),
    logout: token => request("/v1/operators/logout", { method: "POST", token, body: {} }),
    read: token => request(`/v1/${domain}`, { token }),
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
    importCuriosities(token, rows) {
      if (domain !== "music" || !localWriterAllowed) throw new Error("music_lan_read_only");
      return request("/v1/music/curiosities/import", {method:"POST",token,body:{rows}});
    },
    saveCuriosity(token, edit) {
      if (domain !== "music" || !localWriterAllowed) throw new Error("music_lan_read_only");
      return request("/v1/music/curiosities", {method:"PUT",token,body:edit});
    },
    async media(token, sha) {
      if (domain !== "programs") throw new Error("invalid_local_domain");
      if (typeof sha !== "string" || !/^[a-f0-9]{64}$/.test(sha)) throw new Error("invalid_media_reference");
      const response = await fetchRequest(new URL(`/v1/programs/media/${sha}`, origin), {
        redirect: "error", signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${deviceKey}`, "x-housemix-operator-session": token },
      });
      const mime = response.headers.get("content-type");
      const size = Number(response.headers.get("content-length"));
      if (!response.ok || !/^image\/(png|jpeg|webp|gif|avif)$/.test(mime ?? "") || size < 1 || size > 25_165_824) {
        await response.body?.cancel();
        throw new Error("program_media_unavailable");
      }
      const content = Buffer.from(await response.arrayBuffer());
      if (content.length !== size || createHash("sha256").update(content).digest("hex") !== sha) {
        throw new Error("program_media_integrity_failure");
      }
      return `data:${mime};base64,${content.toString("base64")}`;
    },
    watch(token, replica, onSnapshot, onError) {
      const { WebSocket } = require("ws");
      let socket;
      let timer;
      let stopped = false;
      let failures = 0;
      let recovery = false;
      async function connect() {
        if (stopped) return;
        try {
          let state = await replica.read();
          if (!state || recovery) {
            const snapshot = await request(`/v1/${domain}`, { token });
            if (stopped) return;
            state = await replica.installSnapshot({ cursor: snapshot.cursor, rows: domain === "music" ? [{ state: snapshot.state, history: snapshot.history }] : snapshot.programs });
            recovery = false;
          }
          if (stopped) return;
          const url = new URL(`/v1/${domain}/realtime`, origin);
          url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
          url.searchParams.set("after", state.cursor);
          const connection = new WebSocket(url, {
            ...(tls || {}),
            handshakeTimeout: 5000,
            maxPayload: 4 * 1024 * 1024,
            headers: { authorization: `Bearer ${deviceKey}`, "x-housemix-operator-session": token },
          });
          socket = connection;
          connection.on("open", () => {
            failures = 0;
            if (!stopped) onSnapshot(domain === "music" ? { cursor: state.cursor, ...state.rows[0] } : { cursor: state.cursor, programs: state.rows });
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
              if (message.type !== domain || stopped) return;
              const receipt = await replica.applyPage(message);
              const applied = await replica.read();
              if (!stopped && connection.readyState === WebSocket.OPEN) {
                onSnapshot(domain === "music" ? { cursor: applied.cursor, ...applied.rows[0] } : { cursor: applied.cursor, programs: applied.rows });
                connection.send(JSON.stringify({ type: "ack", ...receipt }));
              }
            } catch (error) {
              if (error.message === "journal_sequence_gap") recovery = true;
              connection.terminate();
            }
          });
          connection.on("error", () => {});
          connection.once("close", (code, reason) => {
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
        if (!localWriterAllowed) throw new Error("music_lan_read_only");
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
