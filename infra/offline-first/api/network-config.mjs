/**
 * Network exposure guard for the local House Mix API.
 *
 * LAN transport is intentionally unavailable until HTTPS, certificate
 * validation, firewall guidance and the LAN acceptance suite are implemented.
 * HOUSEMIX_ALLOW_LAN is not an override for this hard stop.
 */
export function resolveApiHost(env = process.env) {
  const requestedHost = env.HOUSEMIX_API_HOST || "127.0.0.1";

  if (requestedHost !== "127.0.0.1") {
    throw new Error(
      "LAN binding is hard-disabled: HTTPS transport and LAN security acceptance tests are not implemented. " +
      "HOUSEMIX_ALLOW_LAN cannot bypass this safety gate."
    );
  }

  return "127.0.0.1";
}

function ipv4(address) {
  if (typeof address !== "string" || !/^(\d{1,3}\.){3}\d{1,3}$/.test(address)) return null;
  const octets = address.split(".").map(Number);
  return octets.some(octet => octet > 255) ? null : octets.reduce((value, octet) => value * 256 + octet, 0) >>> 0;
}

export function resolveLocalDatabase(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("House Mix Server requires a local PostgreSQL URL.");
  }
  if (url.hostname.toLowerCase() === "localhost") url.hostname = "127.0.0.1";
  const address = ipv4(url.hostname);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || address === null ||
      (address >>> 24) !== 127 || url.pathname.length < 2 || url.search || url.hash) {
    throw new Error("House Mix Server requires a local PostgreSQL URL.");
  }
  if (!url.port) url.port = "5432";
  return url.href;
}

const privateRanges = [[ipv4("10.0.0.0"), 8], [ipv4("172.16.0.0"), 12], [ipv4("192.168.0.0"), 16]];
const sameRange = (left, right, prefix) => (left >>> (32 - prefix)) === (right >>> (32 - prefix));

/** Staged listener for enrolled snapshot clients after the LAN gate is approved. */
export function resolveSnapshotLan(env, interfaces) {
  const host = env.HOUSEMIX_SNAPSHOT_LAN_HOST;
  if (!host) return null;
  if (env.HOUSEMIX_SNAPSHOT_LAN_APPROVED !== "true") throw new Error("Snapshot LAN requires approval after local network acceptance.");
  const numericHost = ipv4(host);
  const range = privateRanges.find(([address, bits]) => numericHost !== null && sameRange(numericHost, address, bits));
  if (!range || !Object.values(interfaces).flat().some(entry => entry && !entry.internal && entry.address === host)) {
    throw new Error("Snapshot LAN needs an assigned private IPv4 address.");
  }
  const cidrs = (env.HOUSEMIX_SNAPSHOT_LAN_CIDRS || "").split(",").map(value => value.trim());
  if (cidrs.length > 16) throw new Error("Too many snapshot LAN subnets.");
  const allowed = cidrs.map(cidr => {
    const [address, prefixText, extra] = cidr.split("/");
    const network = ipv4(address);
    const prefix = Number(prefixText);
    if (extra !== undefined || network === null || !/^\d{1,2}$/.test(prefixText || "") ||
        prefix < 16 || prefix > 32 || !sameRange(network, range[0], range[1])) {
      throw new Error("Snapshot LAN needs explicit private IPv4 CIDRs.");
    }
    return [network, prefix];
  });
  if (!allowed.some(([network, prefix]) => sameRange(numericHost, network, prefix))) {
    throw new Error("Snapshot LAN host is outside the configured subnets.");
  }
  return {
    host,
    allows(peer) {
      const remote = ipv4(peer?.replace(/^::ffff:/, ""));
      return remote !== null && allowed.some(([network, prefix]) => sameRange(remote, network, prefix));
    },
  };
}
