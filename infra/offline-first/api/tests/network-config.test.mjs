import test from "node:test";
import assert from "node:assert/strict";
import { resolveApiHost, resolveLocalDatabase, resolveSnapshotLan } from "../network-config.mjs";

test("defaults to IPv4 loopback", () => {
  assert.equal(resolveApiHost({}), "127.0.0.1");
});

test("accepts explicit IPv4 loopback", () => {
  assert.equal(resolveApiHost({ HOUSEMIX_API_HOST: "127.0.0.1" }), "127.0.0.1");
});

test("the station API only connects to a PostgreSQL database on its own computer", () => {
  assert.equal(resolveLocalDatabase("postgres://test:pass@localhost/housemix_test"),
    "postgres://test:pass@127.0.0.1:5432/housemix_test");
  assert.equal(resolveLocalDatabase("postgresql://test@127.0.0.2:8080/housemix_test"),
    "postgresql://test@127.0.0.2:8080/housemix_test");
  for (const url of [
    "postgres://test@10.0.1.5/housemix_test",
    "postgres://test@db.example.invalid/housemix_test",
    "postgres://test@127.0.0.300/housemix_test",
    "postgres://test@127.0.0.1/housemix_test?host=db.example.invalid",
    "postgres://test@127.0.0.1",
    "https://127.0.0.1/housemix_test",
  ]) assert.throws(() => resolveLocalDatabase(url), /requires a local PostgreSQL URL/);
});

test("does not let HOUSEMIX_ALLOW_LAN bypass the hard stop", () => {
  for (const host of ["0.0.0.0", "192.168.1.20", "10.0.0.8", "203.0.113.10", "::"]) {
    assert.throws(
      () => resolveApiHost({ HOUSEMIX_API_HOST: host, HOUSEMIX_ALLOW_LAN: "true" }),
      /LAN binding is hard-disabled/
    );
  }
});

test("rejects LAN binding even when the opt-in flag is absent", () => {
  assert.throws(
    () => resolveApiHost({ HOUSEMIX_API_HOST: "192.168.0.10" }),
    /LAN binding is hard-disabled/
  );
});

test("snapshot LAN requires approval, an assigned private interface and explicit peer subnets", () => {
  const interfaces = { ethernet: [{ address: "192.168.20.10", internal: false }] };
  const env = {
    HOUSEMIX_SNAPSHOT_LAN_HOST: "192.168.20.10",
    HOUSEMIX_SNAPSHOT_LAN_APPROVED: "true",
    HOUSEMIX_SNAPSHOT_LAN_CIDRS: "192.168.20.0/24",
  };
  assert.equal(resolveSnapshotLan({}, interfaces), null);
  assert.throws(() => resolveSnapshotLan({ ...env, HOUSEMIX_SNAPSHOT_LAN_APPROVED: "false" }, interfaces), /approval/);
  assert.throws(() => resolveSnapshotLan({ ...env, HOUSEMIX_SNAPSHOT_LAN_HOST: "192.168.20.11" }, interfaces), /assigned private/);
  assert.throws(() => resolveSnapshotLan({ ...env, HOUSEMIX_SNAPSHOT_LAN_CIDRS: "0.0.0.0/0" }, interfaces), /private IPv4 CIDRs/);
  const lan = resolveSnapshotLan(env, interfaces);
  assert.equal(lan.allows("::ffff:192.168.20.99"), true);
  assert.equal(lan.allows("192.168.21.99"), false);
  assert.equal(lan.allows("127.0.0.1"), false);
});
