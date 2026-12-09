"use strict";

function createImageDownloadCoordinator(load, onJoin) {
  const sources = new Map();
  const destinations = new Map();
  return (url, hint, station, force, category) => {
    const source = JSON.stringify([station, url]);
    const destination = JSON.stringify([source, category, Boolean(force)]);
    const pending = destinations.get(destination);
    if (pending) { onJoin(); return pending; }
    // A second category can reuse the PNG just persisted by the first one.
    const previous = sources.get(source);
    const job = (previous || Promise.resolve()).catch(() => {}).then(() => load(url, hint, station, force))
      .finally(() => {
        destinations.delete(destination);
        if (sources.get(source) === job) sources.delete(source);
      });
    sources.set(source, job);
    destinations.set(destination, job);
    return job;
  };
}

module.exports = { createImageDownloadCoordinator };
