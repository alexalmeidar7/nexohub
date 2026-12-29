const assert=require('node:assert/strict'),fs=require('node:fs');
const asar=require('@electron/asar');const path=require('node:path');const file=process.argv[2]??'release-locutor/win-unpacked/resources/app.asar';
assert.ok(fs.existsSync(file),'Locutor ASAR missing');const entries=new Set(asar.listPackage(file).map(x=>x.replace(/^[/\\]/,'').replace(/\\/g,'/')));
const pkg=JSON.parse(asar.extractFile(file,'package.json').toString());assert.equal(pkg.main,'desktop/locutor-main.cjs');assert.ok(entries.has('dist/locutor.html'));assert.ok(entries.has('desktop/locutor-main.cjs'));assert.ok(entries.has('desktop/locutor-preload.cjs'));assert.ok(!entries.has('desktop/main.cjs'));assert.ok(!entries.has('desktop/preload.cjs'));assert.ok(!entries.has('dist/index.html'));assert.ok(!fs.existsSync(path.join(path.dirname(file),'runtime')));console.log('Locutor: standalone entry, no HMD shell or runtime.');
for(const file of ['locutor-local-session','locutor-updates','close-now','workstation-pairing','team-link','local-program-api','local-program-tls','local-journal-replica','lan-discovery']){
 assert.ok(entries.has(`desktop/${file}.cjs`),`Missing local Locutor module: ${file}`);
}
