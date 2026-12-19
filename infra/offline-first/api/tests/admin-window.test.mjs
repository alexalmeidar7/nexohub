import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {mkdtemp,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {_electron as electron} from "playwright";
import {localAdmin} from "../access-vault.mjs";

const directory=await mkdtemp(join(tmpdir(),"hm-vault-"));
const file=join(directory,"vault.enc"),tenant=randomUUID(),account="alex@nexobrasil.net",secret=randomBytes(32).toString("hex");
const options={directory,tenant,account,secret,file};
await localAdmin({...options,action:"initialize"});
await writeFile(join(directory,"central.json"),JSON.stringify({vault:file,stations:[{tenant,directory,name:"Lab"}]}),{flag:"wx"});
const app=await electron.launch({chromiumSandbox:true,env:Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^(?:HOUSEMIX_|PG|DATABASE_URL$|NODE_OPTIONS$|ELECTRON_)/i.test(name))),args:[resolve("infra/offline-first/admin/main.cjs"),"--user-data-dir="+directory,"--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]});
try{
  const page=await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.locator("#station").selectOption(tenant);
  await page.fill("#account",account);
  const submit=async(id,password=secret)=>{
    await page.fill("#secret",password);
    await page.click("#"+id);
    await page.waitForFunction(()=>!document.querySelector("#identity").disabled);
    assert.equal(await page.inputValue("#secret"),"");
  };
  await submit("load","invalid");
  assert.equal(await page.isVisible("#changes"),false);
  await submit("load");
  await page.check('input[value="programs"]');
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:0})});
  await submit("issue");
  assert.equal((await localAdmin({...options,action:"status"})).revision,0);
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})});
  await submit("load");
  await page.check('input[value="programs"]');
  await submit("issue");
  await submit("load");
  await page.selectOption("#action","create");
  await page.fill("#email","lab@example.invalid");
  await page.fill("#password",randomBytes(24).toString("hex"));
  await page.check('input[value="programs"]');
  await submit("issue");
  const dir=await localAdmin({...options,action:"directory"});
  assert.equal(dir.revision,2);
  assert.equal(dir.accounts[0].email,"lab@example.invalid");
  assert(!JSON.stringify(dir).includes("verifier"));
  await submit("load");
  await page.selectOption("#action","block");
  await submit("issue");
  assert.equal((await localAdmin({...options,action:"directory"})).accounts[0].blocked,true);
  for(const action of ["unblock","permissions","reset","revoke"]){
    await submit("load");
    await page.selectOption("#action",action);
    if(action==="permissions")await page.selectOption("#role","operator");
    if(action==="reset")await page.fill("#password",randomBytes(24).toString("hex"));
    await submit("issue");
  }
  const end=await localAdmin({...options,action:"directory"});
  assert.equal(end.revision,7);
  assert.equal(end.accounts[0].blocked,false);
  assert.equal(end.accounts[0].role,"operator");
  assert.equal(await page.inputValue("#password"),"");
  console.log("PASS unblock, permissions, reset and session revocation issued from visual console");
  console.log("PASS Super Admin Electron offline, invalid secret, cancel, license, account, block, no verifier in directory");
}finally{await app.close()}
