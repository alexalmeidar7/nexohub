"use strict";
// Publishes the station's site on its own server (FTP or FTPS), straight from this computer.
// The page that was there before the first publication stays on the server, with another name.
const net = require("node:net");
const tls = require("node:tls");
const INDEX = "index.html", PREVIOUS = "index-antes-do-house-mix.html", MARK = "Publicado via Nexo", TIMEOUT = 30_000;
const clean = value => { const text = String(value ?? ""); if (/[\r\n\0]/.test(text)) throw new Error("Dados do servidor inválidos."); return text; };

class Ftp {
  constructor(config) {
    this.host = clean(config.host).trim().replace(/^ftps?:\/\//i, "").replace(/\/.*$/, "");
    this.port = Number(config.port) || 21; this.secure = config.protocol === "ftps"; this.buffer = ""; this.waiting = []; this.lines = []; this.early = []; this.failure = null;
    if (!this.host || this.port < 1 || this.port > 65535) throw new Error("Confira o endereço do servidor.");
  }
  attach(socket) {
    this.socket = socket; socket.setTimeout(TIMEOUT, () => socket.destroy(new Error("O servidor demorou para responder.")));
    socket.on("data", data => { this.buffer += data.toString("utf8"); this.read(); });
    socket.on("error", error => this.fail(error)); socket.on("close", () => this.fail(new Error("O servidor fechou a conexão.")));
  }
  fail(error) { this.failure ??= error; for (const { reject } of this.waiting.splice(0)) reject(this.failure); }
  read() {
    for (let end; (end = this.buffer.indexOf("\n")) >= 0;) {
      const line = this.buffer.slice(0, end).replace(/\r$/, ""); this.buffer = this.buffer.slice(end + 1); this.lines.push(line);
      const code = /^(\d{3}) /.exec(line)?.[1];
      if (!code || (this.lines.length > 1 && !this.lines[0].startsWith(code))) continue;
      const answer = { code: Number(code), text: this.lines.join("\n") }; this.lines = [];
      // Small files: the confirmation may arrive together with the previous answer, before anyone waits for it.
      const next = this.waiting.shift(); if (next) next.resolve(answer); else this.early.push(answer);
    }
  }
  answer() { return this.early.length ? Promise.resolve(this.early.shift()) : this.failure ? Promise.reject(this.failure) : new Promise((resolve, reject) => this.waiting.push({ resolve, reject })); }
  async send(command, ...accepted) {
    const next = this.answer(); this.socket.write(command + "\r\n"); const reply = await next;
    if (accepted.length && !accepted.includes(Math.floor(reply.code / 100))) throw Object.assign(new Error(reply.code === 530 ? "Usuário ou senha recusados pelo servidor." : "O servidor respondeu: " + reply.text.slice(0, 200)), { code: reply.code });
    return reply;
  }
  async open(config) {
    const socket = net.connect({ host: this.host, port: this.port }); this.attach(socket);
    if ((await this.answer()).code !== 220) throw new Error("O endereço não é de um servidor FTP.");
    if (this.secure) {
      await this.send("AUTH TLS", 2);
      socket.removeAllListeners("data"); socket.removeAllListeners("close");
      // Shared hosting servers answer with the certificate of the company, not of the station's domain.
      const safe = tls.connect({ socket, servername: net.isIP(this.host) ? undefined : this.host, rejectUnauthorized: false });
      await new Promise((resolve, reject) => { safe.once("secureConnect", resolve); safe.once("error", reject); });
      safe.on("session", session => { this.session = session; }); this.attach(safe);
      await this.send("PBSZ 0", 2); await this.send("PROT P", 2);
    }
    const user = await this.send("USER " + clean(config.username), 2, 3);
    if (user.code === 331) await this.send("PASS " + clean(config.password), 2);
    await this.send("TYPE I", 2);
  }
  async data(command, body) {
    let port, host = this.socket.remoteAddress ?? this.host;
    const extended = await this.send("EPSV");
    if (extended.code === 229) port = Number(/\|\|\|(\d+)\|/.exec(extended.text)?.[1]);
    else { const parts = /(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/.exec((await this.send("PASV", 2)).text); port = parts && Number(parts[5]) * 256 + Number(parts[6]); }
    if (!port) throw new Error("O servidor não abriu o envio de arquivos.");
    const plain = net.connect({ host, port }); let socket = plain; const chunks = [];
    plain.setTimeout(TIMEOUT, () => plain.destroy(new Error("O envio parou no meio.")));
    const closed = new Promise((resolve, reject) => { plain.once("error", reject); plain.once("close", resolve); });
    closed.catch(() => {});
    try {
      await this.send(command, 1);
      if (this.secure) {
        socket = tls.connect({ socket: plain, servername: net.isIP(this.host) ? undefined : this.host, rejectUnauthorized: false, session: this.session ?? this.socket.getSession?.() });
        await new Promise((resolve, reject) => { socket.once("secureConnect", resolve); socket.once("error", reject); });
        socket.on("error", () => {});
      }
      const done = this.answer(); done.catch(() => {});
      socket.on("data", chunk => chunks.push(chunk));
      if (body !== undefined) socket.end(body); else socket.resume();
      await closed;
      const reply = await done;
      if (Math.floor(reply.code / 100) !== 2) throw new Error("O servidor não confirmou o arquivo: " + reply.text.slice(0, 200));
      return Buffer.concat(chunks);
    } finally { plain.destroy(); }
  }
  async folder(remote) {
    const parts = clean(remote).split("/").filter(part => part && part !== "." && part !== "..");
    if (clean(remote).startsWith("/")) await this.send("CWD /", 2);
    for (const part of parts) { if ((await this.send("CWD " + part)).code >= 400) { await this.send("MKD " + part, 2); await this.send("CWD " + part, 2); } }
  }
  async exists(name) { return (await this.send("SIZE " + name)).code === 213; }
  // The visitors never find half a file: it arrives with another name and takes the place at the end.
  async put(name, body) {
    const temporary = name + ".housemix"; await this.data("STOR " + temporary, body);
    if (await this.exists(name)) await this.send("DELE " + name, 2);
    await this.send("RNFR " + temporary, 3); await this.send("RNTO " + name, 2);
  }
  close() { try { this.socket?.write("QUIT\r\n"); } catch { /* closed */ } this.socket?.destroy(); }
}

async function publishSite({ action, config, html, images = [] }, readImage) {
  if (config?.protocol === "sftp") throw new Error("SFTP ainda não é suportado. Use FTP ou FTPS.");
  const client = new Ftp(config ?? {});
  try {
    await client.open(config);
    await client.folder(config.remote_path || "/");
    if (action === "test") return { ok: true, entries: (await client.data("NLST")).toString("utf8").split(/\r?\n/).filter(name => name && name !== "." && name !== "..").length };
    if (typeof html !== "string" || !html.includes(MARK) || html.length > 4_000_000 || images.length > 100) throw new Error("Página inválida.");
    let bytes = 0;
    if (images.length) {
      const main = (await client.send("PWD", 2)).text.match(/"((?:[^"]|"")*)"/)?.[1].replace(/""/g, "\"");
      await client.folder("housemix-imagens");
      for (const name of images) {
        const sha = /^([a-f0-9]{64})\.(?:png|jpg|webp|gif)$/.exec(name)?.[1];
        if (!sha) throw new Error("Imagem inválida.");
        if (await client.exists(name)) continue;
        const { bytes: content } = await readImage(sha); await client.put(name, content); bytes += content.length;
      }
      if (main) await client.send("CWD " + main, 2); else await client.send("CDUP", 2);
    }
    let kept = false;
    if (await client.exists(INDEX) && !(await client.exists(PREVIOUS)) && !(await client.data("RETR " + INDEX)).includes(MARK)) {
      await client.send("RNFR " + INDEX, 3); await client.send("RNTO " + PREVIOUS, 2); kept = true;
    }
    const page = Buffer.from(html, "utf8");
    try { await client.put(INDEX, page); }
    catch (error) { if (kept) { await client.send("RNFR " + PREVIOUS).catch(() => {}); await client.send("RNTO " + INDEX).catch(() => {}); } throw error; }
    return { ok: true, files: images.length + 1, bytes: bytes + page.length, kept };
  } catch (error) {
    if (["ENOTFOUND", "EAI_AGAIN"].includes(error.code)) throw new Error("Endereço do servidor não encontrado. Confira o host e a internet.");
    if (["ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH"].includes(error.code)) throw new Error("O servidor não respondeu. Confira o host e a porta.");
    throw error;
  } finally { client.close(); }
}
module.exports = { publishSite, PREVIOUS };
