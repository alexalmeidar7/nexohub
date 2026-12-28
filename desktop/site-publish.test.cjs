const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { spawn, execFileSync } = require("node:child_process");
const { publishSite, PREVIOUS } = require("./site-publish.cjs");
const ready = (() => { try { execFileSync("python3", ["-c", "import pyftpdlib,OpenSSL"], { stdio: "ignore" }); return true; } catch { return false; } })();
const page = text => `<html>${text}<footer>Publicado via Nexo</footer></html>`;
for (const secure of [false, true]) test(`publishes by ${secure ? "FTPS" : "FTP"} and keeps the page that was there`, { skip: !ready, timeout: 40_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ftp-")), root = path.join(dir, "raiz"), port = secure ? 21521 : 21520, site = path.join(root, "public_html");
  fs.mkdirSync(site, { recursive: true }); fs.writeFileSync(path.join(site, "index.html"), "SITE ANTIGO");
  if (secure) execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=x", "-keyout", dir + "/c.pem", "-out", dir + "/c.crt"], { stdio: "ignore" });
  const server = spawn("python3", ["-c", `
from pyftpdlib.authorizers import DummyAuthorizer
from pyftpdlib.handlers import FTPHandler, TLS_FTPHandler
from pyftpdlib.servers import FTPServer
a=DummyAuthorizer();a.add_user('u','p',${JSON.stringify(root)},perm='elradfmwMT')
H=${secure ? "TLS_FTPHandler" : "FTPHandler"}
if ${secure ? "True" : "False"}:
  H.certfile=${JSON.stringify(dir + "/c.crt")};H.keyfile=${JSON.stringify(dir + "/c.pem")};H.tls_control_required=True;H.tls_data_required=True
H.authorizer=a;FTPServer(('127.0.0.1',${port}),H).serve_forever()`], { stdio: "ignore" });
  try {
    await new Promise(resolve => setTimeout(resolve, 1500));
    const config = { protocol: secure ? "ftps" : "ftp", host: "127.0.0.1", port, username: "u", password: "p", remote_path: "/public_html" }, sha = "a".repeat(64);
    assert.deepEqual(await publishSite({ action: "test", config }), { ok: true, entries: 1 });
    const send = html => publishSite({ action: "publish", config, html, images: [sha + ".png"] }, async () => ({ bytes: Buffer.alloc(300_000, 7) }));
    const first = await send(page("um")); assert.equal(first.kept, true); assert.equal(first.files, 2);
    assert.equal((await send(page("dois"))).kept, false);
    assert.equal(fs.readFileSync(path.join(site, "index.html"), "utf8"), page("dois"));
    assert.equal(fs.readFileSync(path.join(site, PREVIOUS), "utf8"), "SITE ANTIGO");
    assert.equal(fs.statSync(path.join(site, "housemix-imagens", sha + ".png")).size, 300_000);
    assert.equal((await publishSite({ action: "test", config: { ...config, remote_path: "/public_html/nova/pasta" } })).entries, 0);
    await assert.rejects(publishSite({ action: "test", config: { ...config, password: "errada" } }), /Usuário ou senha/);
    await assert.rejects(publishSite({ action: "test", config: { ...config, username: "u\r\nDELE index.html" } }), /inválidos/);
  } finally { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});
