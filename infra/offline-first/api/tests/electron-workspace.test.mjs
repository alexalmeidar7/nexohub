import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { _electron as electron } from "playwright";
import postgres from "postgres";
import {broadcastId} from "../commercial-data.mjs";

const databaseUrl = new URL(process.env.DATABASE_URL);
if (databaseUrl.hostname !== "127.0.0.1" || databaseUrl.pathname !== "/housemix_test") {
  throw new Error("Requires a disposable loopback housemix_test database");
}
const base = process.env.HOUSEMIX_TEST_ISOLATED_LOOPBACK==="true"?"http://127.0.0.2:8080":"http://127.0.0.1:8080";
const home = await mkdtemp(join(tmpdir(), "housemix-workspace-smoke-"));
const systemEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^(?:HOUSEMIX_|PG|DATABASE_URL$|NODE_OPTIONS$|ELECTRON_|PROGRAMFILES$|LOCALAPPDATA$)/i.test(name)));
const db = postgres(databaseUrl.href, { max: 1 });
const isolated=process.env.HOUSEMIX_TEST_ISOLATED_LOOPBACK==="true";
if(isolated)systemEnv.NODE_OPTIONS="--require=./infra/offline-first/api/tests/loopback-8080.cjs";
const launchApi = () => spawn(process.execPath, ["--import", new URL("./offline-network-guard.mjs",import.meta.url).href, isolated?(process.env.HOUSEMIX_CENTRAL_LAB==="1"?"tmp/central105/runtime/api/server.mjs":"tmp/hmd103/runtime/api/server.mjs"):"desktop/runtime/api/server.mjs"], {
  env: { ...systemEnv, DATABASE_URL: databaseUrl.href, HOUSEMIX_API_HOST: "127.0.0.1", HOUSEMIX_API_PORT: "8080",
    HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_ENABLE_LOCAL_MUSIC: "true", HOUSEMIX_ENABLE_LOCAL_INTERACTIVITY: "true" },
  stdio: "inherit",
  windowsHide: true,
});
let server = launchApi();
let exited = once(server, "exit");
let app;

async function waitForApi() {
  for (let attempt = 0; ; attempt++) {
    const health = await fetch(base + "/health", { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (health?.ok && health.headers.get("X-HouseMix-Local-Process") === String(server.pid)) break;
    if (server.exitCode !== null || attempt >= 40) throw new Error("Synthetic local API unavailable");
    await delay(150);
  }
}
try {
  const testStudio=process.env.HOUSEMIX_TEST_STUDIO==="true";
  await waitForApi();
  const owner = randomUUID(), station = randomUUID(), slug = "desktop-test-" + randomUUID();
  const deviceKey = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(deviceKey).digest();
  const [tenant] = await db`INSERT INTO tenants (slug, display_name) VALUES (${slug}, 'Synthetic station') RETURNING id`;
  await db`INSERT INTO local_devices (tenant_id, device_key_hash, label, device_role, status)
           VALUES (${tenant.id}, ${hash}, 'P', 'primary_server', 'active')`;
  await db`INSERT INTO housemix_music_imports (tenant_id, source_station_id, source_owner_id, source_digest, counts)
           VALUES (${tenant.id}, ${station}, ${owner}, repeat('a', 64), '{}'::jsonb)`;
  await db`INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
           VALUES (${tenant.id}, ${station}, ${owner}, repeat('b', 64))`;
  const domains=["presenters","agenda","clients","blitz","campaigns","ads-categories","broadcast",
    "studio-images","studio-web","teleprompters","promo-screen","citations","promotions",
    "poll-history","battle-history","quiz-history"];
  const receipts=[...domains.filter(domain=>domain!=="presenters"),"blitz-history"];
  await db`INSERT INTO housemix_commercial_imports (tenant_id,domain,source_count,source_digest)
    SELECT ${tenant.id},domain,0,repeat('c',64) FROM unnest(${receipts}::text[]) domain`;
  const programId = randomUUID();
  const program = {
    nome: "Programa sintético", estudio: "FM", horario_inicio: "08:00",
    horario_fim: "09:00", dias_semana: ["Segunda"], ativo: true,
  };
  if(testStudio)Object.assign(program,{horario_inicio:"00:00:00",horario_fim:"23:59:59",
    dias_semana:["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"]});
  await db`INSERT INTO housemix_local_programs (tenant_id, id, version, data)
           VALUES (${tenant.id}, ${programId}, 1, ${db.json(program)})`;
  const credentials = { email: "workspace@example.invalid", password: "SyntheticWorkspace!2026" };
  const provision = await fetch(base + "/v1/operators/provision", {
    method: "POST", signal: AbortSignal.timeout(5000),
    headers: { authorization: "Bearer " + deviceKey, "content-type": "application/json" },
    body: JSON.stringify({ ...credentials, subject: "workspace-test", role: "admin" }),
  });
  assert.equal(provision.status, 201);

  const profile = join(home, "profile");
  await mkdir(profile);
  const automation = join(home, "automation.xml");
  await writeFile(automation, "<musica><interprete>Artista sintético</interprete><titulo>Faixa sintética</titulo><duracao>180</duracao></musica>");
  await writeFile(join(profile, "local-music-sources.json"), JSON.stringify({ [owner]: automation }));
  const launchOffline = () => electron.launch({
    args: [".", "--user-data-dir=" + profile, "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE 127.0.0.2"],
    chromiumSandbox: true,
    env: { ...systemEnv, LOCALAPPDATA: join(home, "local-app-data"), ProgramFiles: join(home, "program-files"),
      HOUSEMIX_DEV_ASSETS_IN_PROFILE: "true",
      HOUSEMIX_LOCAL_API_ENABLED: "false", HOUSEMIX_LOCAL_WORKSPACE_APPROVED: "true",
      HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_API_URL: base,
      HOUSEMIX_PROGRAMS_OWNER_ID: tenant.id, HOUSEMIX_PROGRAMS_DEVICE_KEY: deviceKey,
      HOUSEMIX_ENABLE_LOCAL_MUSIC: "true", HOUSEMIX_MUSIC_OPERATIONAL_APPROVED: "true",
      HOUSEMIX_MUSIC_API_URL: base, HOUSEMIX_MUSIC_TENANT_ID: tenant.id, HOUSEMIX_MUSIC_DEVICE_KEY: deviceKey,
      HOUSEMIX_MUSIC_SOURCE_OWNER_ID: owner, HOUSEMIX_MUSIC_STATION_SLUG: slug },
    timeout: 45000,
  });
  app = await launchOffline();
  const page = await app.firstWindow();
  if(testStudio)app.process().stderr?.on("data",output=>{
    for(const line of String(output).split("\n"))if(line.includes("Local studio feed"))console.warn(line.trim());
  });
  page.setDefaultTimeout(isolated?30000:12000);
  await page.waitForURL("housemix://desktop/?app=local-workspace");
  const isolatedProfile = await app.evaluate(({ app }) => app.getPath("userData"));
  assert.equal(isolatedProfile, profile);
  const rendererNetworkBlocked = await page.evaluate(url => fetch(url).then(() => false, () => true), base + "/health");
  assert.equal(rendererNetworkBlocked, true);
  const canReadSource = id => page.evaluate(stationId =>
    window.houseMixDesktop.readLocalMusicSource(stationId).then(() => true, () => false), id);
  assert.equal(await canReadSource(owner), false);

  await page.getByRole("textbox", { name: "E-mail local" }).fill(credentials.email);
  await page.getByLabel("Senha local").fill(credentials.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.getByText("Realtime conectado", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "Faixa sintética", exact: true }).waitFor();
  const [play] = await db`SELECT musica, duration_seconds FROM housemix_local_music_plays WHERE tenant_id = ${tenant.id}`;
  assert.deepEqual(play, { musica: "Faixa sintética", duration_seconds: 180 });
  assert.equal(await canReadSource(randomUUID()), false);
  const status = page.locator("[data-nexo-status-chip]");
  await status.getByText("Distribuindo dados").waitFor({ state: "attached" });
  await status.click();
  await page.getByRole("tooltip").getByText("Dispositivo: P · principal").waitFor({ state: "attached" });
  await page.getByRole("tooltip").getByText(/Dispositivos conectados: 1/).waitFor({ state: "attached" });
  await status.click();
  await page.getByRole("button", { name: "Programas", exact: true }).click();
  await page.getByLabel("E-mail", { exact: true }).fill(credentials.email);
  await page.getByLabel("Senha", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Entrar no servidor local" }).click();
  await page.getByText(program.nome, { exact: true }).first().waitFor();
  await page.getByText("Operadores locais",{exact:true}).click();
  await page.getByRole("button",{name:"Consultar operadores",exact:true}).click();
  await page.getByRole("region",{name:"Dispositivos autorizados"}).getByText(/P · Servidor principal · Sessões válidas [1-9]/).waitFor();
  await page.getByRole("button",{name:"Configurações",exact:true}).click();
  const database=page.getByRole("region",{name:"Gestão do banco local"});
  await database.getByText("PostgreSQL disponível").waitFor({timeout:12000});
  await database.getByText("Recebimento do Super Admin").waitFor();
  await database.getByText("Distribuição na rede local").waitFor();
  await page.getByRole("button",{name:"Programas",exact:true}).first().click();
  console.log("PASS authenticated database settings and return to programs");
  console.log("PASS: primary admin device inventory and session count in offline renderer");
  await page.getByTitle("Editar", { exact: true }).first().click();
  await page.getByPlaceholder("Digite o nome do programa").fill("Programa editado no Electron");
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  await page.getByText("Programa editado no Electron", { exact: true }).first().waitFor();
  const [stored] = await db`SELECT version, data->>'nome' AS nome FROM housemix_local_programs
    WHERE tenant_id = ${tenant.id} AND id = ${programId}`;
  assert.deepEqual(stored, { version: 2, nome: "Programa editado no Electron" });
  const rendererErrors=[];
  page.on("pageerror",error=>rendererErrors.push(error.message));
  const local= (operation,value)=>page.evaluate(([op,payload])=>window.houseMixDesktop.localPrograms(op,payload),[operation,value]);
  for(const domain of domains.slice(0,13)){
    const catalogue=await local("commercial-list",domain);
    assert.ok(Array.isArray(catalogue.rows),domain);
    assert.equal(catalogue.canWrite,true,domain);
  }
  const activityId=randomUUID();
  await local("interactivity",{method:"PUT",path:"/activities/"+activityId,body:{
    kind:"poll",title:"Enquete do teste Electron",state:"draft",choices:["A","B"],operationId:randomUUID(),expectedVersion:0,
  }});
  await page.getByRole("button",{name:"Enquetes",exact:true}).click();
  await page.getByText("Enquete do teste Electron",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Apresentadores",exact:true}).click();
  await page.getByRole("button",{name:"Novo apresentador",exact:true}).click();
  await page.getByLabel("Nome",{exact:true}).fill("Apresentador do teste Electron");
  const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=","base64");
  await page.getByLabel("Foto",{exact:true}).setInputFiles({name:"apresentador.png",mimeType:"image/png",buffer:image});
  await page.getByRole("button",{name:"Salvar",exact:true}).click();
  await page.getByText("Apresentador salvo.",{exact:true}).waitFor();
  const [presenter]=await db`SELECT data FROM housemix_presenter_catalog
    WHERE tenant_id=${tenant.id} AND data->>'nome'='Apresentador do teste Electron'`;
  const imageHash=createHash("sha256").update(image).digest("hex");
  assert.ok(presenter);
  assert.match(await local("media",imageHash),/^data:image\/png;base64,/);
  const clientId=randomUUID();
  const savedClient=await local("commercial-save",{domain:"clients",id:clientId,expectedVersion:0,operationId:randomUUID(),
    inactive:false,data:{nome:"Cliente do teste Electron",ativo:true,logo_url:"/__housemix_program_media/"+imageHash}});
  assert.equal(savedClient.version,1);
  await page.getByRole("button",{name:"Clientes",exact:true}).click();
  await page.getByText("Cliente do teste Electron",{exact:true}).first().waitFor();
  for(const label of ["Apresentadores","Agenda","Clientes","Blitz","Logos de Patrocinadores","Campanhas ADS",
    "Batalha Musical","Quiz","Broadcast","Cenários por imagens","Cenários Web","Teleprompter","Tela de Promoções"]){
    const button=page.getByRole("button",{name:label,exact:true});
    await button.click();
    await page.locator("button[aria-pressed=true]").filter({hasText:label}).first().waitFor();
    await page.getByText("Carregando módulo local…",{exact:true}).waitFor({state:"hidden"});
    assert.deepEqual(rendererErrors,[],label);
  }
  if(testStudio){
    const save=(domain,data,id=randomUUID(),expectedVersion=0)=>local("commercial-save",
      {domain,data,id,expectedVersion,operationId:randomUUID(),inactive:false});
    const reference="/__housemix_program_media/"+imageHash;
    await save("broadcast",{assunto:"Broadcast no Electron",ticker:"Ticker local"},broadcastId);
    await save("studio-images",{nome:"Parede teste",rows:2,cols:2,programa_ids:[programId],art:reference});
    await save("studio-web",{nome:"Cenário teste",orientation:"horizontal",tv_count:1,content:{gradient:true}});
    assert.match(await local("studio-xml","broadcast"),/<titulo>Broadcast no Electron<\/titulo>/);
    async function readFeed(filename,contains){
      const target=await page.evaluate(([station,name])=>window.houseMixDesktop.getXmlPath(station,name),[slug,filename]);
      assert.ok(target.toLowerCase().startsWith(home.toLowerCase()+"\\"),"Studio target must stay within the test profile");
      for(let attempt=0;attempt<80;attempt++){
        const content=await readFile(target,"utf8").catch(error=>{
          if(error.code==="ENOENT")return "";
          throw error;
        });
        if(content.includes(contains))return content;
        await delay(250);
      }
      throw Error("Studio feed did not publish the expected value: "+filename);
    }
    const broadcast=await readFeed("broadcast.xml","<titulo>Broadcast no Electron</titulo>");
    assert.match(broadcast,/<ticker>Ticker local<\/ticker>/);
    const wall=await readFeed("cenarios-estudio.xml","file:");
    const url=wall.match(/<background_url>(file:[^<]+)<\/background_url>/)?.[1];
    assert.ok(url);
    const png=await readFile(fileURLToPath(url.replaceAll("&amp;","&")));
    assert.equal(createHash("sha256").update(png).digest("hex"),imageHash);
    await save("broadcast",{assunto:"Broadcast atualizado"},broadcastId,1);
    assert.match(await readFeed("broadcast.xml","<titulo>Broadcast atualizado</titulo>"),/<ticker>Ticker local<\/ticker>/);
    await page.getByRole("button",{name:"Cenários Web",exact:true}).click();
    await page.getByRole("button",{name:"Abrir prévia",exact:true}).click();
    await page.getByRole("button",{name:"Voltar aos cenários",exact:true}).waitFor();
    await page.locator("svg[viewBox][preserveAspectRatio]").waitFor();
    await page.getByRole("button",{name:"Voltar aos cenários",exact:true}).click();
    await page.getByRole("button",{name:"Teleprompter",exact:true}).click();
    await page.getByRole("button",{name:"Abrir operação do teleprompter",exact:true}).click();
    const initial=await local("teleprompter",{action:"read"});
    const message={event:"tp-message",payload:{text:"Mensagem local de estúdio"}};
    await local("teleprompter",{action:"send",event:message});
    const feed=await local("teleprompter",{action:"read",after:initial.cursor,generation:initial.generation});
    assert.equal(feed.events.at(-1)?.payload.text,message.payload.text);
    assert.deepEqual(rendererErrors,[]);
    console.log("PASS: Electron published and refreshed both studio files, resolved PNG bytes, opened a local scene and relayed teleprompter events");
  }
  await page.getByRole("button",{name:"Sair da sessão operacional",exact:true}).click();
  await page.getByRole("button",{name:"Entrar no servidor local",exact:true}).waitFor();
  await assert.rejects(local("commercial-list","clients"),/invalid_local_session/);
  await page.getByRole("button", { name: "Música no Ar", exact: true }).click();
  await page.getByText("Realtime conectado", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await page.getByRole("button", { name: "Entrar", exact: true }).waitFor();
  await status.getByText("Música · Aguardando conexão").waitFor({ state: "attached" });
  assert.equal(await canReadSource(owner), false);
  await app.close();
  if (server.exitCode !== null || !server.kill()) throw Error("test_api_stopped_early");
  await exited;
  server = launchApi();
  exited = once(server, "exit");
  await waitForApi();
  app = await launchOffline();
  const reopened = await app.firstWindow();
  reopened.setDefaultTimeout(15000);
  await reopened.waitForURL("housemix://desktop/?app=local-workspace");
  await reopened.getByRole("button", { name: "Clientes", exact: true }).click();
  await reopened.getByLabel("E-mail", { exact: true }).fill(credentials.email);
  await reopened.getByLabel("Senha", { exact: true }).fill(credentials.password);
  await reopened.getByRole("button", { name: "Entrar no servidor local" }).click();
  await reopened.getByText("Cliente do teste Electron", { exact: true }).first().waitFor();
  await reopened.getByRole("button", { name: "Programas", exact: true }).click();
  await reopened.getByText("Programa editado no Electron", { exact: true }).first().waitFor();
  assert.match(await reopened.evaluate(hash => window.houseMixDesktop.localPrograms("media", hash), imageHash), /^data:image\/png;base64,/);
  console.log("PASS: offline API and Electron relaunch, fresh login, persisted program, client and image");
  console.log("PASS: 14 integrated Desktop modules opened; operator login, Programs edit, presenter media, client persistence, poll read, Music capture, tenant scope, WebSocket and logout verified");
} finally {
  try {
    await app?.close();
  } finally {
    if (server.exitCode === null && server.signalCode === null) server.kill();
    await Promise.all([exited, db.end({ timeout: 5 })]);
  }
}
