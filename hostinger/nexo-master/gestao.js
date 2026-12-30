"use strict";
const $ = id => document.getElementById(id), CHAVE = "nexo-master-chave";
const guardar = v => { try { v ? localStorage.setItem(CHAVE, v) : localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ } };
let chave = new URLSearchParams(location.hash.slice(1)).get("chave") || (() => { try { return localStorage.getItem(CHAVE); } catch { return null; } })() || "";
if (location.hash) history.replaceState(null, "", location.pathname);
let dados = null, aba = "acessos", quantos = 60, feito = null;
const rascunhos = new Map();
const el = (tag, classe, texto, filhos = []) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; e.append(...filhos); return e; };
const botao = (texto, acao, classe) => { const b = el("button", classe, texto); b.type = "button"; b.onclick = async () => { b.disabled = true; try { await acao(); } catch (e) { avisar(e.message); } b.disabled = false; }; return b; };
function avisar(texto) { $("aviso").textContent = texto; $("aviso").hidden = !texto; }
async function pedir(corpo) {
  let r; try { r = await fetch("index.php?r=admin", { method: "POST", headers: { "X-Admin": chave }, body: JSON.stringify(corpo) }); } catch { throw Error("Sem conexão com o site. Confira a internet e tente de novo."); }
  if (r.status === 403) { guardar(""); entrar("Essa chave não confere. Copie de novo do arquivo CHAVE-DA-GESTAO."); throw Error("Chave não confere."); }
  if (r.status === 409) throw Error("Já existe um acesso com este e-mail ou para esta rádio.");
  if (r.status === 400 && String(corpo.acao).startsWith("acesso")) throw Error("Confira o nome da rádio e o e-mail. O e-mail não pode ser do housemix.net.");
  if (!r.ok) throw Error("O site não conseguiu salvar agora (código " + r.status + "). Tente de novo.");
  return r.json();
}
function entrar(motivo) { $("tela").hidden = true; $("entrada").hidden = false; if (motivo) $("entrada").querySelector(".sub").textContent = motivo; $("chave").focus(); }
$("entrada").onsubmit = async e => { e.preventDefault(); chave = $("chave").value.trim(); if (chave) await carregar().catch(() => {}); };
async function carregar() { dados = await pedir({ acao: "lista" }); guardar(chave); $("entrada").hidden = true; $("tela").hidden = false; avisar(""); desenhar(); }
const mudar = async corpo => { await pedir(corpo); await carregar(); };
function grupos() {
  const m = new Map();
  for (const s of dados.musicas) { const g = m.get(s.grupo); if (!g) m.set(s.grupo, { texto: s.texto, vezes: Number(s.vezes), radios: new Set((s.radios || "").split(", ").filter(Boolean)), nomes: [s] }); else { g.vezes += Number(s.vezes); g.nomes.push(s); (s.radios || "").split(", ").filter(Boolean).forEach(r => g.radios.add(r)); } }
  return [...m.values()].sort((a, b) => b.vezes - a.vezes);
}
function perto(a, b) {
  if (a === b) return 1; const n = a.length, m = b.length; if (!n || !m || Math.min(n, m) / Math.max(n, m) < .6) return 0;
  let l = Array.from({ length: m + 1 }, (_, i) => i); for (let i = 1; i <= n; i++) { const c = [i]; for (let j = 1; j <= m; j++) c[j] = Math.min(l[j] + 1, c[j - 1] + 1, l[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); l = c; } return 1 - l[m] / Math.max(n, m);
}
// Só dúvidas: título e artista muito próximos. O mesmo título com artistas sem nada em comum nunca aparece.
function duvidas() {
  const nao = new Set(dados.diferentes.map(d => d.a + "\n" + d.b)), balde = new Map(), pares = [], vistos = new Set();
  const itens = dados.musicas.filter(m => !m.chave.includes("~")).map(m => { const [a, t] = m.chave.split("|"); return { m, a, t, as: a.split("+") }; });
  for (const i of itens) for (const k of ["t" + i.t.slice(0, 4), ...i.as.map(a => "a" + a)]) (balde.get(k) || balde.set(k, []).get(k)).push(i);
  for (const g of balde.values()) for (let i = 0; i < g.length && g.length < 600; i++) for (let j = i + 1; j < g.length; j++) {
    const x = g[i], y = g[j]; if (x.m.grupo === y.m.grupo) continue; const [p, q] = [x.m.chave, y.m.chave].sort(), id = p + "\n" + q; if (vistos.has(id) || nao.has(id)) continue; vistos.add(id);
    const artista = x.as.some(a => y.as.includes(a)) ? 1 : perto(x.a, y.a), titulo = perto(x.t, y.t); if (artista >= .75 && titulo >= .75) pares.push({ x: x.m, y: y.m, nota: artista + titulo });
  }
  return pares.sort((a, b) => b.nota - a.nota);
}
// First access of each station: the master creates it here and sends the message. The password is shown only once.
const recado = f => f.novo ? `Seu House Mix está liberado.\n\n1. Instale o House Mix no computador que fica sempre ligado.\n2. Entre com:\n${f.email}\n${f.senha}\n3. Siga a tela. Ele prepara tudo sozinho.\n\nNos outros computadores, é só instalar e entrar com o mesmo e-mail e senha.`
  : `Senha nova do House Mix (${f.radio}).\n\nNo computador principal da rádio, entre com:\n${f.email}\n${f.senha}\n\nEla passa a ser a senha da rádio.`;
function acessos() {
  const campo = (nome, id, tipo, dica) => { const i = el("input"); i.id = id; i.type = tipo; i.placeholder = dica; i.required = true; i.autocomplete = "off"; return [i, el("label", "", nome, [i])]; };
  const [radio, r1] = campo("Rádio", "a-radio", "text", "Positiva FM"), [email, r2] = campo("E-mail de acesso", "a-email", "email", "contato@suaradio.com.br");
  const qual = el("select"); qual.append(new Option("Rádio nova, sem House Mix ainda", "")); for (const e of dados.estacoes) if (!dados.acessos.some(a => a.dono === e.id)) qual.append(new Option(`${e.nome}, que já usa o House Mix`, e.id));
  qual.onchange = () => { if (qual.value) radio.value = dados.estacoes.find(e => e.id === qual.value).nome; };
  const forma = el("form", "", null, [el("h2", "", "Novo acesso da rádio"), el("label", "", "Para quem é", [qual]), r1, r2, el("button", "", "Criar acesso")]);
  forma.onsubmit = async e => { e.preventDefault(); try { const x = await pedir({ acao: "acesso-criar", radio: radio.value, email: email.value.trim(), dono: qual.value }); feito = { novo: !qual.value, radio: radio.value, email: email.value.trim().toLowerCase(), senha: x.senha }; await carregar(); } catch (erro) { avisar(erro.message); } };
  const lado = el("div", "mensagem", null, feito ? [el("h2", "", "Mensagem pronta"), el("pre", "", recado(feito)), botao("Copiar mensagem", async () => { await navigator.clipboard.writeText(recado(feito)); avisar("Mensagem copiada. A senha só aparece agora: se perder, gere outra."); })]
    : [el("h2", "", "Mensagem pronta"), el("pre", "", "Depois de criar, a mensagem com o e-mail e a senha aparece aqui para você copiar.")]);
  const senha = (a, acao) => async () => { const x = await pedir({ acao, email: a.email }); feito = { novo: acao === "acesso-liberar" || a.pendente && !Number(a.existe), radio: a.radio, email: a.email, senha: x.senha }; await carregar(); scrollTo(0, 0); };
  const estado = a => Number(a.pendente) ? (a.usado || Number(a.existe) ? "Senha nova esperando ser usada" : a.computador ? `Preparando em ${a.computador}` : "Esperando o primeiro acesso") : `Principal: ${a.computador || "computador da rádio"}, desde ${new Date(a.usado).toLocaleDateString("pt-BR")}`;
  return [el("div", "novo", null, [forma, lado]), ...dados.acessos.map(a => el("div", "item linha", null, [el("div", "", null, [el("div", "nome", a.radio), el("div", "sub", a.email), el("div", "sub", estado(a))]), el("div", "acoes", null, [botao("Gerar outra senha", senha(a, "acesso-senha"), "claro"),
    ...(a.computador ? [botao("Trocar o principal", async () => { if (confirm(`Liberar outro computador para ser o principal da ${a.radio}? Faça isso só se o atual não for mais usado. Os dados não passam sozinhos: use uma cópia.`)) await senha(a, "acesso-liberar")(); }, "claro")] : [])])]))];
}
const situacoes = { autorizada: "Recebendo e enviando", pendente: "Esperando você autorizar", bloqueada: "Bloqueada" };
function desenhar() {
  const g = grupos(), sem = g.filter(x => !x.texto), com = g.filter(x => x.texto), dv = duvidas(), espera = dados.estacoes.filter(e => e.situacao === "pendente").length;
  $("resumo").textContent = `${sem.length} sem texto, ${com.length} prontas, ${dados.estacoes.length} rádios`;
  $("abas").replaceChildren(...[["acessos", `Acessos das rádios (${dados.acessos.length})`], ["sem", `Sem curiosidade (${sem.length})`], ["com", `Cadastradas (${com.length})`], ["duvida", `Podem ser a mesma música (${dv.length})`], ["radios", espera ? `Rádios (${espera} para autorizar)` : `Rádios (${dados.estacoes.length})`]].map(([id, nome]) => { const b = el("button", "", nome); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(aba === id)); b.onclick = () => { aba = id; quantos = 60; desenhar(); }; return b; }));
  const busca = $("busca").value.trim().toLowerCase(), bate = t => !busca || t.toLowerCase().includes(busca); $("busca").hidden = aba === "radios" || aba === "acessos";
  let itens;
  if (aba === "acessos") itens = acessos();
  else if (aba === "radios") itens = dados.estacoes.map(e => el("div", "item linha", null, [el("div", "", null, [el("div", "nome", e.nome), el("div", "sub", `${situacoes[e.situacao] || e.situacao}. Última conversa: ${e.visto ? new Date(e.visto).toLocaleString("pt-BR") : "nunca"}`)]), e.situacao === "autorizada" ? botao("Bloquear", () => mudar({ acao: "estacao", id: e.id, situacao: "bloqueada" }), "claro") : botao("Autorizar", () => mudar({ acao: "estacao", id: e.id, situacao: "autorizada" }))]));
  else if (aba === "duvida") itens = dv.filter(p => bate(p.x.musica + p.x.artista + p.y.musica + p.y.artista)).slice(0, quantos).map(p => el("div", "item linha", null, [el("div", "", null, [p.x, p.y].map(m => el("div", "", null, [el("span", "nome", m.musica), el("span", "sub", "  " + m.artista)]))), el("div", "acoes", null, [botao("Juntar", () => mudar({ acao: "juntar", a: p.x.chave, b: p.y.chave })), botao("São diferentes", () => mudar({ acao: "diferentes", a: p.x.chave, b: p.y.chave }), "claro")])]));
  else itens = (aba === "sem" ? sem : com).filter(x => bate(x.texto + x.nomes.map(n => n.musica + " " + n.artista).join(" "))).slice(0, quantos).map(x => {
    const m = x.nomes[0], campo = el("textarea"); campo.value = rascunhos.get(m.chave) ?? x.texto; campo.placeholder = "Escreva a curiosidade desta música"; campo.setAttribute("aria-label", "Curiosidade de " + m.musica); campo.oninput = () => rascunhos.set(m.chave, campo.value);
    const nomes = el("div", "", null, [el("div", "nome", m.musica), el("div", "sub", m.artista), el("div", "sub", `Tocou ${x.vezes} ${x.vezes === 1 ? "vez" : "vezes"}${x.radios.size ? " em " + [...x.radios].join(", ") : ""}`)]);
    for (const o of x.nomes.slice(1)) nomes.append(el("div", "outros", `também: ${o.musica} - ${o.artista}`, [botao("Separar", () => mudar({ acao: "separar", chave: o.chave }), "claro")]));
    return el("div", "item", null, [nomes, el("div", "", null, [campo, el("div", "acoes", null, [botao("Salvar para todas as rádios", async () => { if (!campo.value.trim() && !x.texto) throw Error("Escreva o texto antes de salvar."); await pedir({ acao: "texto", chave: m.chave, texto: campo.value }); rascunhos.delete(m.chave); await carregar(); avisar(`"${m.musica}" salva. As rádios recebem em até 10 minutos.`); })])])]);
  });
  const total = aba === "sem" ? sem.length : aba === "com" ? com.length : aba === "duvida" ? dv.length : 0; $("mais").hidden = itens.length < quantos || total <= quantos;
  $("lista").replaceChildren(...(itens.length ? itens : [el("div", "vazio", busca ? "Nada encontrado com essa busca." : { sem: "Todas as músicas já têm curiosidade.", com: "Nenhuma curiosidade cadastrada ainda.", duvida: "Nenhuma dúvida para resolver.", radios: "Nenhuma rádio conectada ainda. Elas aparecem aqui depois de atualizar para a 1.0.131." }[aba])]));
}
$("mais").onclick = () => { quantos += 60; desenhar(); }; $("busca").oninput = () => { quantos = 60; desenhar(); };
chave ? carregar().catch(e => { if (!$("entrada").hidden) return; $("tela").hidden = false; avisar(e.message); }) : entrar();
