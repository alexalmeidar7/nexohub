import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:https";
import { request as httpsRequest } from "node:https";
import { resolveTlsOptions } from "../tls-config.mjs";
import { createSnapshotLanServer } from "../snapshot-lan.mjs";

function createCertificateFixture() {
  const dir = mkdtempSync(join(tmpdir(), "housemix-tls-"));
  const keyPath = join(dir, "localhost-key.pem");
  const certPath = join(dir, "localhost-cert.pem");
  execFileSync(process.env.HOUSEMIX_TEST_OPENSSL || "openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", keyPath, "-out", certPath, "-days", "1",
    "-subj", "/CN=localhost",
    "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:127.0.0.2"
  ], { stdio: "ignore" });
  return { dir, keyPath, certPath };
}

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { ...options, minVersion: "TLSv1.2" }, (res) => {
      res.resume();
      res.on("end", () => resolve(res));
    });
    req.on("error", reject);
    req.end();
  });
}

test("HTTPS loopback handshake succeeds only when the client trusts the configured certificate", async () => {
  const fixture = createCertificateFixture();
  const server = createServer(
    resolveTlsOptions({
      HOUSEMIX_API_TLS: "true",
      HOUSEMIX_TLS_CERT_FILE: fixture.certPath,
      HOUSEMIX_TLS_KEY_FILE: fixture.keyPath
    }),
    (_req, res) => { res.writeHead(200); res.end("secure"); }
  );

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(Number(process.env.HOUSEMIX_API_TEST_PORT || 0), "127.0.0.1", resolve);
    });
    const address = server.address();
    const url = `https://127.0.0.1:${address.port}/health`;
    const trusted = await request(url, { ca: readFileSync(fixture.certPath) });
    assert.equal(trusted.statusCode, 200);

    await assert.rejects(
      request(url),
      (error) => error.code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
        error.code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
        error.code === "SELF_SIGNED_CERT_IN_CHAIN"
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test("the actual snapshot listener enforces trusted TLS, routes, peer address and request limits", async () => {
  const fixture = createCertificateFixture();
  const tls = resolveTlsOptions({
    HOUSEMIX_API_TLS: "true",
    HOUSEMIX_TLS_CERT_FILE: fixture.certPath,
    HOUSEMIX_TLS_KEY_FILE: fixture.keyPath,
  });
  let peerAllowed = true;
  let time = 0;
  const server = createSnapshotLanServer({
    tls, allows: peer => peerAllowed && peer === "127.0.0.1", now: () => time,
    handle: (_req, res) => res.writeHead(200).end(),
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(Number(process.env.HOUSEMIX_API_TEST_PORT || 0), "127.0.0.1", resolve);
    });
    const base = `https://127.0.0.1:${server.address().port}`;
    const options = { ca: readFileSync(fixture.certPath) };
    await assert.rejects(request(base + "/v1/xml-snapshot"), /self-signed|verify/i);
    assert.equal((await request(base + "/v1/devices/enroll", { ...options, method: "POST" })).statusCode, 404);
    assert.equal((await request(base + "/v1/sync/changes", options)).statusCode, 404);
    peerAllowed = false;
    assert.equal((await request(base + "/v1/xml-snapshot", { ...options, headers: { "x-forwarded-for": "192.168.1.80" } })).statusCode, 403);
    peerAllowed = true;
    for (let i = 0; i < 120; i++) {
      assert.equal((await request(base + "/v1/xml-snapshot?filename=quiz.xml", options)).statusCode, 200);
    }
    assert.equal((await request(base + "/v1/weather-snapshot", options)).statusCode, 429);
    time = 60_000;
    assert.equal((await request(base + "/v1/weather-snapshot", options)).statusCode, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

test("HTTPS refuses a certificate paired with the wrong private key", () => {
  const first = createCertificateFixture();
  const second = createCertificateFixture();
  try {
    assert.throws(
      () => resolveTlsOptions({
        HOUSEMIX_API_TLS: "true",
        HOUSEMIX_TLS_CERT_FILE: first.certPath,
        HOUSEMIX_TLS_KEY_FILE: second.keyPath
      }),
      /certificate configuration is invalid/
    );
  } finally {
    rmSync(first.dir, { recursive: true, force: true });
    rmSync(second.dir, { recursive: true, force: true });
  }
});
