"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const art = require("./splash-art.cjs");

/**
 * While Windows installs, the House Mix is closed: this small script draws the same screen and follows the install.
 * It only looks (process list, size of the program's folder, version of the .exe). If it fails, the install goes on.
 */
const SCRIPT = String.raw`param([string]$Dir,[string]$Exe,[string]$Version,[long]$Before,[int]$ParentId,[string]$Art)
$ErrorActionPreference='Stop'
try{
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase
[xml]$x='<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Width="750" Height="300" WindowStyle="None" AllowsTransparency="True" Background="Transparent" ResizeMode="NoResize" WindowStartupLocation="CenterScreen" Topmost="True" Title="House Mix"><Canvas Width="750" Height="300" TextBlock.Foreground="White" TextBlock.FontFamily="Montserrat, Segoe UI"><Image Name="I" Width="750" Height="300"/><TextBlock Name="H" Canvas.Left="53" Canvas.Top="150" FontSize="24" FontWeight="Bold"/><TextBlock Name="D" Canvas.Left="53" Canvas.Top="181" FontSize="24" FontWeight="Light"/><Border Canvas.Left="53" Canvas.Top="216" Width="426" Height="4" CornerRadius="2" Background="#26FFFFFF"/><Border Name="B" Canvas.Left="53" Canvas.Top="216" Width="0" Height="4" CornerRadius="2" Background="#0055FF"/><TextBlock Name="K" Canvas.Left="54" Canvas.Top="227" FontSize="15" FontWeight="Bold"/><TextBlock Name="T" Canvas.Left="54" Canvas.Top="245" FontSize="14.5" Width="640" TextTrimming="CharacterEllipsis"/><Button Name="C" Canvas.Left="630" Canvas.Top="232" Width="84" Height="34" Content="Fechar" Visibility="Hidden" Background="#0055FF" Foreground="White" BorderThickness="0"/></Canvas></Window>'
$w=[Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $x))
$e=@{};foreach($n in 'I','H','D','B','K','T','C'){$e[$n]=$w.FindName($n)}
$img=New-Object Windows.Media.Imaging.BitmapImage;$img.BeginInit();$img.CacheOption='OnLoad';$img.UriSource=[Uri]$Art;$img.EndInit();$e.I.Source=$img
$e.H.Text='nova versão V. '+$Version
$e.C.Add_Click({$w.Close()});$w.Add_MouseLeftButtonDown({try{$w.DragMove()}catch{}})
$s=@{began=Get-Date;low=$Before;top=0.0;seen=$false;done=$null;busy=0}
function Show2($p,$d,$t){$s.top=[Math]::Max($s.top,$p);$e.B.Width=426*[Math]::Min(100,$s.top)/100;$e.D.Text=$d+' / '+[Math]::Floor($s.top)+'%';$e.K.Text='agora:';$e.T.Text=$t}
function Size2{$n=0L;try{foreach($f in [IO.Directory]::EnumerateFiles($Dir,'*',[IO.SearchOption]::AllDirectories)){try{$n+=(New-Object IO.FileInfo $f).Length}catch{}}}catch{};$n}
function Fail2($t,$c){$timer.Stop();$e.D.Text='não terminou';$e.K.Text='o que aconteceu:';$e.T.Text=$t+' Código '+$c;$e.C.Visibility='Visible'}
$timer=New-Object Windows.Threading.DispatcherTimer;$timer.Interval=[TimeSpan]::FromMilliseconds(900)
$timer.Add_Tick({try{
  $secs=((Get-Date)-$s.began).TotalSeconds
  $setup=@(Get-Process -ErrorAction SilentlyContinue|Where-Object{$_.ProcessName -like 'House-Mix-Desktop-*Setup*' -or $_.ProcessName -like 'installer*'}).Count -gt 0
  if($setup){$s.seen=$true}
  $app=@(Get-Process -Name 'House Mix Desktop' -ErrorAction SilentlyContinue|Where-Object{$_.Id -ne $ParentId -and $_.MainWindowTitle}).Count -gt 0
  $ver='';try{$ver=(Get-Item -LiteralPath $Exe).VersionInfo.ProductVersion}catch{}
  if($app -and $ver -like ($Version+'*')){$w.Close();return}
  if($ver -like ($Version+'*') -and -not $setup){if(-not $s.done){$s.done=Get-Date};Show2 100 'abrindo o House Mix' 'abrindo a versão nova. Está quase pronto.';if(((Get-Date)-$s.done).TotalSeconds -gt 90){Fail2 'Instalou, mas não abriu sozinho. Abra pelo atalho.' 'AT-04'};return}
  if(-not $s.seen){if($secs -gt 150){Fail2 'O Windows não recebeu a permissão para instalar.' 'AT-02'}elseif($secs -lt 6){Show2 4 'fechando o House Mix' 'guardando o que está aberto...'}else{Show2 8 'aguardando o Windows' 'se aparecer a pergunta do Windows, clique em Sim.'};return}
  if(-not $setup -and $secs -gt 20){Fail2 'A instalação parou antes do fim.' 'AT-03';return}
  $n=Size2;if($n -lt $s.low){$s.low=$n}
  $p=12;if($s.low -lt $Before*0.6){$p=25+70*[Math]::Min(1,$n/[Math]::Max(1,$Before))}
  Show2 ([Math]::Min(95,$p)) 'instalando os arquivos' 'instalando o House Mix. Não desligue o computador.'
  if($secs -gt 1200){Fail2 'A instalação passou de 20 minutos.' 'AT-05'}
}catch{}})
Show2 2 'fechando o House Mix' 'guardando o que está aberto...'
# The first show of a hidden process may be ignored by Windows: the second one always counts.
$w.Add_Closed({[Windows.Threading.Dispatcher]::CurrentDispatcher.InvokeShutdown()})
$w.Show();$w.Hide();$w.Show();[void]$w.Activate()
$timer.Start();[Windows.Threading.Dispatcher]::Run()
}catch{}
finally{Remove-Item -LiteralPath (Split-Path -Parent $PSCommandPath) -Recurse -Force -ErrorAction SilentlyContinue}
`;
function folderSize(root) {
  let total = 0;
  const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); try { if (entry.isDirectory()) walk(full); else if (entry.isFile()) total += fs.statSync(full).size; } catch { /* in use or gone */ } } };
  try { walk(root); } catch { /* not readable */ }
  return total;
}
/** Starts the screen that stays while the House Mix is closed. True when it started. */
function startInstallScreen({ exe, version, platform = process.platform, spawnProcess = spawn, temp = os.tmpdir(), pid = process.pid }) {
  if (platform !== "win32") return false;
  try {
    const folder = fs.mkdtempSync(path.join(temp, "housemix-atualizacao-")), script = path.join(folder, "tela.ps1"), picture = path.join(folder, "tela.png"), dir = path.dirname(exe);
    fs.writeFileSync(script, "\ufeff" + SCRIPT, "utf8");
    fs.writeFileSync(picture, Buffer.from(art.updating, "base64"));
    const child = spawnProcess(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", script, "-Dir", dir, "-Exe", exe, "-Version", version,
        "-Before", String(folderSize(dir)), "-ParentId", String(pid), "-Art", picture], { detached: true, stdio: "ignore", windowsHide: true, cwd: temp });
    child.on?.("error", () => {});
    child.unref?.();
    return true;
  } catch { return false; }
}
module.exports = { startInstallScreen, folderSize, SCRIPT };
