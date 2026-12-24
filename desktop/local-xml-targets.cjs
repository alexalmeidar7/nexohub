"use strict";
// Online, the XML folder of a station comes from its name (src/lib/desktopStationSlug.ts): the full
// normalized name, or that name cut right after "fm"/"am" with a mirror folder ending in digits
// (radiofm and radiofm991). Local mode writes to the same folders. The renderer reports them,
// using the official list, and this module only accepts names that come from the station's own name,
// so no station ever writes into another station's folders.
function stationFolderNames(name) {
  if (typeof name !== "string") return null;
  const full = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "").slice(0, 32);
  if (!full) return null;
  return { full, candidate: full.replace(/(fm|am)\d+$/, "$1") };
}
function acceptXmlTargets(name, targets) {
  const names = stationFolderNames(name);
  if (!names || !Array.isArray(targets) || targets.length < 1 || targets.length > 2) return null;
  const mirror = /(fm|am)$/.test(names.candidate) ? new RegExp("^" + names.candidate + "\\d{2,4}$") : null;
  const accepted = [];
  for (const target of targets) {
    if (typeof target !== "string" || !/^[a-z0-9]{1,40}$/.test(target)) return null;
    if (target !== names.full && target !== names.candidate && !mirror?.test(target)) return null;
    if (!accepted.includes(target)) accepted.push(target);
  }
  return accepted;
}
module.exports = { stationFolderNames, acceptXmlTargets };
