// Test preload only. Block outbound TCP before DNS resolution, including
// fetch, WebSocket, TLS and PostgreSQL connections outside this machine.
import { Socket } from "node:net";
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" ? first.host : args[1];
  if (!["127.0.0.1", "::1"].includes(host)) throw Error("offline_test_network_blocked");
  return connect.apply(this, args);
};
