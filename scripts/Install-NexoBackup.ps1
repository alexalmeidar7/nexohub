#Requires -RunAsAdministrator
param([Parameter(Mandatory=$true)][string]$Configuration)
$ErrorActionPreference='Stop'
$name='HouseMixNexoBackup'
$root=Join-Path ([Environment]::GetFolderPath('ProgramFiles')) $name
if((Get-Service -Name $name -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $root)){throw 'Existing installation. Preserve the current instance.'}
$manifest=Get-Content -LiteralPath "$PSScriptRoot\manifesto.json" -Raw | ConvertFrom-Json
$files=@('NexoBackupService.exe','node.exe','nexo-backup.mjs')
foreach($file in $files){
  $entry=@($manifest.files | Where-Object name -CEQ $file)
  if($entry.Count -ne 1 -or (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $file)).Hash -ne $entry[0].sha256){throw 'Package integrity failure'}
}
# The service must never bootstrap a missing history after reboot.
$cfg=Get-Content -LiteralPath $Configuration -Raw -Encoding UTF8 | ConvertFrom-Json
if($cfg.HOUSEMIX_AUTHORITY_INITIAL_A_APPROVED -or $cfg.HOUSEMIX_AUTHORITY_GATEWAY_APPROVED -cne 'true'){throw 'Use an initialized authority and approved configuration'}
foreach($field in 'HOUSEMIX_AUTHORITY_STATE_DIR','HOUSEMIX_AUTHORITY_STATIONS_FILE','HOUSEMIX_AUTHORITY_ADMIN_PRIVATE_KEY_FILE','NEXO_BACKUP_CERT','NEXO_BACKUP_KEY'){
  if($cfg.$field -notmatch '^[a-zA-Z]:[\\/]' -or !(Test-Path -LiteralPath $cfg.$field)){throw "Invalid local path for $field"}
}
if(!(Get-ChildItem -LiteralPath $cfg.HOUSEMIX_AUTHORITY_STATE_DIR -Filter '*.authority.json' -File)){throw 'Missing authority history'}
if(Test-Path -LiteralPath (Join-Path $cfg.HOUSEMIX_AUTHORITY_STATE_DIR 'authority.lock')){throw 'Authority locked. Stop the interactive Gateway first.'}
New-Item -ItemType Directory -Path $root | Out-Null
& icacls.exe $root /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX' | Out-Null
if($LASTEXITCODE){throw 'ACL failure'}
foreach($file in $files){
  $target=Join-Path $root $file
  [IO.File]::Copy((Join-Path $PSScriptRoot $file),$target,$false)
  if((Get-FileHash -LiteralPath $target).Hash -ne ($manifest.files | Where-Object name -CEQ $file).sha256){throw 'Copy mismatch'}
}
[IO.File]::Copy((Resolve-Path -LiteralPath $Configuration).Path,(Join-Path $root 'service.json'),$false)
$exe=Join-Path $root 'NexoBackupService.exe'
& $exe --check
if($LASTEXITCODE){throw 'Invalid service configuration'}
$created=Invoke-CimMethod -ClassName Win32_Service -MethodName Create -Arguments @{
 Name=$name;DisplayName='House Mix Nexo Backup';PathName=('"'+$exe+'"');ServiceType=[byte]16
 ErrorControl=[byte]1;StartMode='Automatic';StartName='NT AUTHORITY\LocalService';DesktopInteract=$false
}
if($created.ReturnValue -ne 0){throw "Service registration failed $($created.ReturnValue)"}
Start-Service -Name $name
(Get-Service -Name $name).WaitForStatus('Running',[TimeSpan]::FromMinutes(1))
Get-Service -Name $name
