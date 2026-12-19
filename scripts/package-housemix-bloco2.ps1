param([string]$OutputDirectory = 'artifacts/housemix-bloco2',
  [ValidatePattern('^[a-f0-9]{32}$')][string]$BuildId = [guid]::NewGuid().ToString('N'))

$ErrorActionPreference = 'Stop'
$workspace = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$output = [IO.Path]::GetFullPath((Join-Path $workspace $OutputDirectory))
if (!$output.StartsWith($workspace + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'A saída deve ficar no workspace oficial.'
}
New-Item -ItemType Directory -Path $output -Force | Out-Null
$buildRoot = Join-Path $workspace ('tmp/housemix-bloco2-' + $BuildId)
$payload = Join-Path $buildRoot 'pacote'
New-Item -ItemType Directory -Path $payload -Force | Out-Null
if (Get-ChildItem -LiteralPath $payload -Force) { throw 'A pasta de entrega precisa estar vazia.' }

Push-Location $workspace
try {
  & "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe "/out:$payload\NexoBackupService.exe" /reference:System.ServiceProcess.dll /reference:System.Web.Extensions.dll (Resolve-Path scripts/NexoBackupService.cs).Path
  if ($LASTEXITCODE -ne 0) { throw 'Service compilation failed' }
  Copy-Item -LiteralPath 'scripts/Install-NexoBackup.ps1' -Destination $payload
  & npm.cmd run desktop:bundle-local-api
  if ($LASTEXITCODE -ne 0) { throw 'Falha no bundle da API local.' }
  & node scripts/package-offline-pilot.mjs $buildRoot
  if ($LASTEXITCODE -ne 0) { throw 'Falha ao validar ou gerar os instaladores.' }
  $installers = [ordered]@{
    'Desktop-Homologacao.exe' = (Join-Path $buildRoot 'desktop')
    'Locutor-Homologacao.exe' = (Join-Path $buildRoot 'locutor')
  }
  foreach ($name in $installers.Keys) {
    $files = @(Get-ChildItem -LiteralPath $installers[$name] -File -Filter '*-Setup.exe')
    if ($files.Count -ne 1 -or $files[0].Length -eq 0) { throw "Instalador ausente ou ambíguo: $name" }
    Copy-Item -LiteralPath $files[0].FullName -Destination (Join-Path $payload $name)
  }
  $runtime=Join-Path $buildRoot 'desktop\win-unpacked\resources\runtime'
  $plan=Get-ChildItem -LiteralPath $runtime -File -Recurse | Where-Object {$_.Extension -ne '.pdb'} | ForEach-Object {
    @{file=$_.FullName.Substring($runtime.Length+1);hash=(Get-FileHash -LiteralPath $_.FullName).Hash}
  }
  $plan | ConvertTo-Json | Set-Content -LiteralPath "$payload\runtime.json" -Encoding UTF8
  Copy-Item scripts/pilot-server.ps1,infra/offline-first/api/scripts/sync-reserves.mjs,infra/offline-first/api/program-backup.mjs -Destination $payload
  (Get-Content "$payload\sync-reserves.mjs" -Raw).Replace('../program-backup.mjs','./program-backup.mjs') | Set-Content "$payload\sync-reserves.mjs" -Encoding UTF8
  & "$payload\pilot-server.ps1" -Desktop (Join-Path $buildRoot 'desktop\win-unpacked') -CheckOnly
  Copy-Item -LiteralPath "$runtime\tools\nexo-backup.mjs","$runtime\node\node.exe","NEXO_BACKUP_INTEGRACAO.md" -Destination $payload

  @'
@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $m=Get-Content -LiteralPath 'manifesto.json' -Raw | ConvertFrom-Json; foreach($name in @('Desktop-Homologacao.exe','Locutor-Homologacao.exe','pilot-server.ps1','runtime.json','sync-reserves.mjs','program-backup.mjs','node.exe','nexo-backup.mjs','Install-NexoBackup.ps1','NexoBackupService.exe')){$i=@($m.files | Where-Object name -CEQ $name); if($i.Count -ne 1 -or (Get-FileHash -LiteralPath $name -Algorithm SHA256).Hash -ne $i[0].sha256){exit 1}}"
if errorlevel 1 (
  echo Arquivos ausentes ou com hash divergente. Extraia novamente o pacote.
  exit /b 1
)
echo House Mix Bloco 2 - Homologacao
choice /c DLSRNIX /n /m "[D] Desktop [L] Locutor [S] Servidor novo [R] Retomar servidor [N] Gateway [I] Instalar servico [X] Sair: "
if errorlevel 7 exit /b 0
if errorlevel 6 goto service
if errorlevel 5 goto nexo
if errorlevel 4 goto resume
if errorlevel 3 goto server
if not errorlevel 1 exit /b 1
if errorlevel 2 (
  start "" /wait "%~dp0Locutor-Homologacao.exe"
) else (
  start "" /wait "%~dp0Desktop-Homologacao.exe"
)
exit /b %errorlevel%
:service
echo Informe o caminho do JSON de configuracao local do servico.
powershell.exe -NoProfile -File ".\Install-NexoBackup.ps1"
exit /b %errorlevel%
:nexo
"%~dp0node.exe" "%~dp0nexo-backup.mjs"
exit /b %errorlevel%
:resume
set "resume=-StartOnly"
goto launch
:server
set "resume="
:launch
echo Informe a pasta do Desktop instalado, sem aspas.
powershell.exe -NoProfile -File ".\pilot-server.ps1" %resume%
exit /b %errorlevel%
'@ | Set-Content -LiteralPath (Join-Path $payload 'Instalar-Homologacao.bat') -Encoding ASCII

  @'
House Mix Offline First — Bloco 2 — pacote de homologação

Extraia o ZIP inteiro antes de executar Instalar-Homologacao.bat. Escolha Desktop
ou Locutor. S prepara servidor novo em conta de ensaio vazia. R retoma o Host.
Os instaladores têm identidade e perfil de homologação separados.

O Desktop abre diretamente o workspace local. Use um servidor de homologação
previamente provisionado e o convite e certificado da emissora de teste.
Não use banco, convite ou credenciais de produção.

As pendências de Preview, Fire TV, vMix em composição e servidores B/C estão no
roteiro incluído. Este pacote é candidato a piloto local.
'@ | Set-Content -LiteralPath (Join-Path $payload 'LEIA-ME.txt') -Encoding UTF8
  Copy-Item -LiteralPath 'docs/HOUSEMIX_PILOTO_FISICO.md' -Destination $payload
  $manifest = @(
    Get-ChildItem -LiteralPath $payload -File | Sort-Object Name | ForEach-Object {
      @{name=$_.Name;size=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash}
    }
  )
  @{channel='homologacao';files=$manifest} | ConvertTo-Json -Depth 4 |
    Set-Content -LiteralPath (Join-Path $payload 'manifesto.json') -Encoding UTF8

  $version='1.0.3-R5'
  $suffix = Get-Date -Format 'yyyyMMdd-HHmmss'
  $archive = Join-Path $output "House-Mix-Bloco2-$version-Homologacao-$suffix.zip"
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::CreateFromDirectory($payload,$archive,[IO.Compression.CompressionLevel]::Fastest,$false)
  $zip = [IO.Compression.ZipFile]::OpenRead($archive)
  try {
    if ($zip.Entries.Count -ne ($manifest.Count + 1)) { throw 'Contagem inesperada de arquivos no ZIP.' }
    foreach ($expected in $manifest) {
      $entry = $zip.GetEntry($expected.name)
      if (!$entry -or $entry.Length -ne $expected.size) { throw "Entrada ZIP inválida: $($expected.name)" }
      $stream = $entry.Open()
      try {
        $hash = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash
        if ($hash -ne $expected.sha256) { throw "SHA-256 inválido no ZIP: $($expected.name)" }
      } finally { $stream.Dispose() }
    }
  } finally { $zip.Dispose() }
  $zipHash = Get-FileHash -LiteralPath $archive -Algorithm SHA256
  "$($zipHash.Hash)  $(Split-Path -Leaf $archive)" | Set-Content -LiteralPath "$archive.sha256" -Encoding ASCII
  Write-Output "ZIP verificado: $archive"
  Write-Output "SHA-256: $($zipHash.Hash)"
} finally {
  Pop-Location
}
