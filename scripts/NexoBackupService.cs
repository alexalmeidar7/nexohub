using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Threading;
using System.Web.Script.Serialization;

sealed class NexoBackupService : ServiceBase {
    const string NameId = "HouseMixNexoBackup";
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    Process child;
    volatile bool stopping;
    readonly ManualResetEvent ready = new ManualResetEvent(false);
    NexoBackupService() { ServiceName=NameId; CanShutdown=true; AutoLog=false; }
    static void Main(string[] args) {
        using(var service=new NexoBackupService()) {
            if(args.Length==1 && args[0]=="--check") { service.Settings(); return; }
            if(args.Length==1 && args[0]=="--probe") {
                service.Launch(false);
                service.OnStop();
                return;
            }
            ServiceBase.Run(service);
        }
    }
    ProcessStartInfo Settings(){
        var node=Path.Combine(root,"node.exe");
        var gateway=Path.Combine(root,"nexo-backup.mjs");
        if(!File.Exists(node)||!File.Exists(gateway))throw new FileNotFoundException();
        var start=new ProcessStartInfo(node,"\""+gateway+"\""){
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
        };
        var values=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(File.ReadAllText(Path.Combine(root,"service.json")));
        var allowed=new HashSet<string>{"HOUSEMIX_AUTHORITY_STATE_DIR","HOUSEMIX_AUTHORITY_STATIONS_FILE",
          "HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE","HOUSEMIX_AUTHORITY_ADMIN_TOKEN","HOUSEMIX_AUTHORITY_PORT",
          "NEXO_BACKUP_CERT","NEXO_BACKUP_KEY","HOUSEMIX_AUTHORITY_GATEWAY_APPROVED"};
        start.EnvironmentVariables.Clear();
        foreach(var k in new[]{"SystemRoot","WINDIR","TEMP","TMP","ProgramData"}) {
            var val=Environment.GetEnvironmentVariable(k);
            if(!String.IsNullOrEmpty(val))start.EnvironmentVariables[k]=val;
        }
        foreach(var pair in values) {
            if(!allowed.Remove(pair.Key)||String.IsNullOrWhiteSpace(pair.Value))throw new InvalidDataException();
            start.EnvironmentVariables[pair.Key]=pair.Value;
        }
        if(allowed.Count!=0||values["HOUSEMIX_AUTHORITY_GATEWAY_APPROVED"]!="true")throw new InvalidDataException();
        start.EnvironmentVariables["NEXO_BACKUP_SCM"]="true";
        return start;
    }
    protected override void OnStart(string[] args){Launch(true);}
    void Launch(bool managed){
        stopping=false; ready.Reset();
        child=new Process { StartInfo=Settings(),EnableRaisingEvents=true };
        child.OutputDataReceived+=(s,e)=>{if(e.Data=="NEXO_READY")ready.Set();};
        child.Exited+=(s,e)=>{ready.Set();if(!stopping)Environment.Exit(1);};
        if(managed)RequestAdditionalTime(60000);
        child.Start();child.BeginOutputReadLine();child.BeginErrorReadLine();
        if(!ready.WaitOne(45000)||child.HasExited){OnStop();throw new InvalidOperationException("Gateway unavailable");}
    }
    protected override void OnShutdown(){OnStop();}
    protected override void OnStop(){
        stopping=true;
        if(child!=null&&!child.HasExited){
            try {child.StandardInput.WriteLine("STOP");child.StandardInput.Close();}catch(IOException){}
            if(!child.WaitForExit(25000))throw new System.TimeoutException("Gateway still draining");
        }
    }
}
