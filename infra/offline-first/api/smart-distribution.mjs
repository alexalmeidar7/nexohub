const priorities = { music: 0, programs: 1, scripts: 2, commercial: 2 };

export function createSmartDistribution({ maxReads = 4, cacheMs = 250, priorityBurst = 8, maxQueued = 128 } = {}) {
  if (!Number.isSafeInteger(maxReads) || maxReads < 1 || !Number.isSafeInteger(priorityBurst) || priorityBurst < 1 ||
      !Number.isSafeInteger(maxQueued) || maxQueued < maxReads || !Number.isFinite(cacheMs) || cacheMs < 0) {
    throw new Error("invalid_distribution_limits");
  }
  const tenants = new Map();
  const snapshots = new Map();
  const queued = [];
  const activeByTenant = new Map();
  let reads = 0;
  let scheduled = false;
  let prioritized = 0;

  function dispatch() {
    scheduled = false;
    while (reads < maxReads && queued.length) {
      // Normally serve on-air music first. After a bounded burst, serve the
      // oldest waiting read so Programas/Roteiros cannot starve indefinitely.
      let index = 0;
      if (prioritized < priorityBurst) {
        for (let i = 1; i < queued.length; i++) {
          if (queued[i].priority < queued[index].priority) index = i;
        }
        if (index !== 0) prioritized++;
        else prioritized = 0;
      } else prioritized = 0;
      const [job] = queued.splice(index, 1);
      reads++;
      activeByTenant.set(job.tenant, (activeByTenant.get(job.tenant) ?? 0) + 1);
      void Promise.resolve().then(job.load).then(job.resolve, job.reject).finally(() => {
        reads--;
        const remaining = activeByTenant.get(job.tenant) - 1;
        if (remaining) activeByTenant.set(job.tenant, remaining);
        else activeByTenant.delete(job.tenant);
        dispatch();
      });
    }
  }

  function enqueue(tenant, priority, load) {
    if (queued.length >= maxQueued) return Promise.reject(new Error("distribution_queue_full"));
    const result = new Promise((resolve, reject) => queued.push({ tenant, priority, load, resolve, reject }));
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(dispatch);
    }
    return result;
  }

  // What each open computer still has to confirm (music changes all the time and is left out).
  const deliveries = new Map();
  const deliveryKey = (tenant, device) => JSON.stringify([tenant, device]);
  function delivery(tenant, device) {
    const key = deliveryKey(tenant, device);
    let state = deliveries.get(key);
    if (!state) deliveries.set(key, state = { waiting: new Set(), receivedAt: null });
    return state;
  }

  const snapshotKey = (tenant, filename) => JSON.stringify([tenant, filename]);

  function stationModule(tenant, module) {
    if (!Object.hasOwn(priorities, module)) throw new Error("unsupported_distribution_module");
    let station = tenants.get(tenant);
    if (!station) tenants.set(tenant, station = new Map());
    let channel = station.get(module);
    if (!channel) station.set(module, channel = { listeners: new Set(), pages: new Map() });
    return channel;
  }

  return {
    subscribe(tenant, module, device, wake) {
      const channel = stationModule(tenant, module);
      const connection = { device, wake };
      channel.listeners.add(connection);
      return () => {
        if (!channel.listeners.delete(connection)) return;
        if (![...channel.listeners].some(other => other.device === device)) deliveries.get(deliveryKey(tenant, device))?.waiting.delete(module);
        if (channel.listeners.size) return;
        const station = tenants.get(tenant);
        station.delete(module);
        if (!station.size) tenants.delete(tenant);
      };
    },
    // Which computers of this station have the House Mix open right now.
    devices(tenant) {
      return [...new Set([...(tenants.get(tenant)?.values() ?? [])].flatMap(channel => [...channel.listeners].map(connection => connection.device)))];
    },
    publish(tenant, module) {
      const channel = tenants.get(tenant)?.get(module);
      if (!channel) return;
      channel.pages.clear();
      for (const connection of [...channel.listeners]) {
        if (module !== "music") delivery(tenant, connection.device).waiting.add(module);
        // A broken subscriber cannot turn a committed write into a reported
        // failure or prevent the other devices from receiving the event.
        try { connection.wake(); } catch { /* the journal remains replayable */ }
      }
    },
    // The computer confirmed that it saved everything of this module up to here.
    received(tenant, module, device) {
      if (module === "music") return;
      const state = delivery(tenant, device);
      if (state.waiting.delete(module)) state.receivedAt = Date.now();
    },
    delivered(tenant, device) {
      const state = deliveries.get(deliveryKey(tenant, device));
      return { sending: Boolean(state?.waiting.size), receivedAt: state?.receivedAt ?? null };
    },
    publishSnapshot(tenant, filename) {
      snapshots.delete(snapshotKey(tenant, filename));
    },
    readSnapshot(tenant, filename, load) {
      const key = snapshotKey(tenant, filename);
      const pending = snapshots.get(key);
      if (pending) return pending;
      // Snapshot validity includes the current primary and timestamp.
      // Share concurrent reads, then query again on the next request.
      const result = enqueue(tenant, filename === "musica.xml" ? priorities.music : 2, load);
      snapshots.set(key, result);
      const release = () => {
        if (snapshots.get(key) === result) snapshots.delete(key);
      };
      void result.then(release, release);
      return result;
    },
    read(tenant, module, cursor, load) {
      const channel = tenants.get(tenant)?.get(module);
      if (!channel) return Promise.resolve([]);
      const cached = channel.pages.get(cursor);
      if (cached && (cached.expiresAt === null || cached.expiresAt > performance.now())) return cached.result;
      if (channel.pages.size >= 32) channel.pages.delete(channel.pages.keys().next().value);
      const result = enqueue(tenant, priorities[module], load);
      const entry = { result, expiresAt: null };
      channel.pages.set(cursor, entry);
      void result.then(() => { entry.expiresAt = performance.now() + cacheMs; }, () => {
        if (channel.pages.get(cursor) === entry) channel.pages.delete(cursor);
      });
      return result;
    },
    presence(tenant) {
      const modules = {};
      const devices = new Set();
      let connections = 0;
      for (const [module, channel] of tenants.get(tenant) ?? []) {
        const subscribers = new Set();
        for (const { device } of channel.listeners) {
          subscribers.add(device);
          devices.add(device);
        }
        connections += channel.listeners.size;
        modules[module] = { connections: channel.listeners.size, devices: subscribers.size };
      }
      return { connections, devices: devices.size, modules };
    },
    activity(tenant) {
      return {
        queuedReads: queued.filter(job => job.tenant === tenant).length,
        activeReads: activeByTenant.get(tenant) ?? 0,
      };
    },
  };
}
