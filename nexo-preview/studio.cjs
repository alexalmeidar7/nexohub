const fs=require('node:fs'),path=require('node:path'),{spawn,execFile}=require('node:child_process'),{promisify}=require('node:util');
const run=promisify(execFile);
exports.register=({app,ipcMain})=>{
 const {dialog,BrowserWindow}=require('electron');
 const settings=()=>path.join(app.getPath('userData'),'studio.json');
 const read=()=>{try{return JSON.parse(fs.readFileSync(settings(),'utf8'))}catch{return {root:'',devices:[],station:'positivafm',history:[]}}};
 const save=s=>{fs.mkdirSync(path.dirname(settings()),{recursive:true});fs.writeFileSync(settings(),JSON.stringify(s,null,2));return s};
 let server=null,busy=false;
 const cmd=(file,args,cwd)=>run(file,args,{cwd,windowsHide:true,timeout:120000,maxBuffer:4*1024*1024}).then(x=>x.stdout.trim());
 const git=(args,root)=>cmd('git',args,root);
 async function verify(root){if(!root||!fs.existsSync(path.join(root,'package.json')))throw Error('Selecione o ambiente TV existente.');const branch=await git(['branch','--show-current'],root);if(!/^(feat|feature)\/nexo-tv[-/]/.test(branch))throw Error('Ambiente não isolado em branch TV. Nenhuma alteração efetuada.');const remote=await git(['remote','get-url','origin'],root);if(!/alexalmeidar7[/:]nexohub(?:\.git)?$/i.test(remote))throw Error('Repositório inválido.');return branch}
 const npm=(args,root)=>cmd(process.platform==='win32'?'node':'npm',process.platform==='win32'?[path.join(path.dirname(process.execPath),'npm-cli.js'),...args]:args,root);
 async function start(root){await verify(root);if(server)return;const vite=path.join(root,'node_modules','vite','bin','vite.js');if(!fs.existsSync(vite))throw Error('Dependências ausentes no ambiente TV.');try{await fetch('http://127.0.0.1:8080',{signal:AbortSignal.timeout(1000)});throw Error('Porta 8080 ocupada; não será utilizado servidor de outro projeto.')}catch(e){if(e.message.startsWith('Porta'))throw e}
 server=spawn('node',[vite,'--host','127.0.0.1','--port','8080','--strictPort'],{cwd:root,windowsHide:true,stdio:'ignore'});const child=server;child.on('error',()=>{if(server===child)server=null});child.on('exit',()=>{if(server===child)server=null});for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,500));if(!server)throw Error('Servidor encerrou durante inicialização.');try{const response=await fetch('http://127.0.0.1:8080',{signal:AbortSignal.timeout(1000)});if(response.ok)return}catch{}}child.kill();throw Error('Servidor não respondeu.')}
 app.on('before-quit',()=>server?.kill());
 ipcMain.handle('studio:action',async(event,name,arg)=>{if(event.senderFrame.url!==require('node:url').pathToFileURL(path.join(__dirname,'studio.html')).href)return {ok:false,error:'Origem não autorizada'};if(busy)return {ok:false,error:'Operação em andamento'};busy=true;try{let s=read(),data;switch(name){
 case 'state':data=s;break;
 case 'choose':{const d=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{properties:['openDirectory']});if(!d.canceled){await verify(d.filePaths[0]);if(server){server.kill();server=null} s.root=d.filePaths[0];save(s)}data=s;break}
 case 'start':await start(s.root);data='http://127.0.0.1:8080/'+s.station+'/player/tv';break;
 case 'station':if(!['positivafm','interativa'].includes(arg))throw Error('Emissora inválida');s.station=arg;data=save(s);break;
 case 'diagnose':data={branch:await verify(s.root),changes:await git(['status','--short'],s.root),server:!!server};break;
 case 'device':{if(!arg||!/^([0-9]{1,3}\.){3}[0-9]{1,3}(:[0-9]{1,5})?$/.test(arg.ip)||!String(arg.name).trim())throw Error('Informe nome e IP válido');s.devices=s.devices.filter(d=>d.ip!==arg.ip);s.devices.push({name:String(arg.name).slice(0,80),ip:arg.ip});data=save(s);break}
 case 'install':{const device=s.devices.find(d=>d.ip===arg);if(!device)throw Error('TV não cadastrada');const d=await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'APK',extensions:['apk']}]});if(d.canceled)throw Error('Cancelado');await cmd('adb',['connect',device.ip],s.root);const target=device.ip.includes(':')?device.ip:device.ip+':5555';data=await cmd('adb',['-s',target,'install','-r',d.filePaths[0]],s.root);if(!data.includes('Success'))throw Error(data);break}
 case 'checks':await verify(s.root);data=await cmd('gh',['pr','checks'],s.root);break;
 case 'publish':{const branch=await verify(s.root);if(await git(['status','--porcelain'],s.root))throw Error('Revise e consolide as alterações antes da publicação.');const d=await dialog.showMessageBox({type:'question',buttons:['Cancelar','Enviar'],defaultId:0,cancelId:0,message:'Publicar commits existentes da branch '+branch+'?'});if(d.response!==1)throw Error('Cancelado');await git(['push','-u','origin',branch],s.root);data=await cmd('gh',['pr','create','--fill','--draft','--base','main'],s.root);break}
 default:throw Error('Ação indisponível');}return {ok:true,data}}catch(e){return {ok:false,error:String(e.stderr||e.message).slice(0,4000)}}finally{busy=false}});
};