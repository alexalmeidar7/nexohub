param([Parameter(Mandatory=$true)][string]$Desktop,[switch]$CheckOnly,[switch]$StartOnly)
$ErrorActionPreference='Stop'
$runtime=Join-Path (Resolve-Path -LiteralPath $Desktop).Path 'resources\runtime'
$plan=Get-Content -Raw -LiteralPath "$PSScriptRoot\runtime.json" | ConvertFrom-Json
foreach($item in $plan){
  $file=Join-Path $runtime $item.file
  if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -cne $item.hash){throw 'Runtime divergente'}
}
$tool=Join-Path $runtime 'provisioner\HouseMix.OfflineFirst.Provisioner.exe'
& $tool --validate-schema
if($LASTEXITCODE){throw 'Schema incompleto'}
if($CheckOnly){return}
$profileRoot=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'HouseMix\OfflineFirst'
$credential=Join-Path $profileRoot 'database-credential.bin'
$marker=Join-Path $profileRoot 'pilot-104.sha256'
if(!$StartOnly){
  if(Test-Path -LiteralPath $profileRoot){throw 'Perfil existente. Use uma conta Windows nova em maquina de ensaio.'}
  $station=(Read-Host 'Nome da emissora de ensaio').Trim()
  if(!$station -or $station.Length -gt 160 -or $station -match '["\\]'){throw 'Nome invalido'}
  & $tool --managed $station
  if($LASTEXITCODE -or !(Test-Path -LiteralPath $credential)){throw 'Provisionamento incompleto'}
  $fingerprint=(Get-FileHash -LiteralPath $credential).Hash
  $stream=[IO.File]::Open($marker,'CreateNew','Write','None')
  try{$stream.Write([Text.Encoding]::ASCII.GetBytes($fingerprint),0,64)}finally{$stream.Dispose()}
}
if(!(Test-Path -LiteralPath $marker) -or (Get-Content -Raw -LiteralPath $marker) -cne (Get-FileHash -LiteralPath $credential).Hash){
  throw 'Credencial nao pertence ao piloto'
}
$env:HOUSEMIX_LOCAL_API_NODE_PATH=Join-Path $runtime 'node\node.exe'
$env:HOUSEMIX_LOCAL_API_SCRIPT_PATH=Join-Path $runtime 'api\server.mjs'
$env:HOUSEMIX_LOCAL_API_WORKING_DIRECTORY=Join-Path $runtime 'api'
$env:HOUSEMIX_ENABLE_LOCAL_PROGRAMS='true'
$env:HOUSEMIX_ENABLE_LOCAL_MUSIC='true'
Write-Host 'Mantenha este console aberto. Para encerrar digite STOP.'
& "$runtime\local-api-host\HouseMix.OfflineFirst.Host.exe"
if($LASTEXITCODE){throw 'Falha do Host'}
