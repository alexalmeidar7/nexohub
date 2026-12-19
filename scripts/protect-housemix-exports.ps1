$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$workspace=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$vault=Join-Path $workspace 'artifacts/housemix-safe'
[IO.Directory]::CreateDirectory($vault) | Out-Null
$hash=[Security.Cryptography.SHA256]::Create()
try {
  foreach ($name in @('supabase_database_dump.json','supabase_local_db.json')) {
    $bytes=[IO.File]::ReadAllBytes((Join-Path $workspace "src/data/$name"))
    $digest=[BitConverter]::ToString($hash.ComputeHash($bytes)).Replace('-','')
    $dest=Join-Path $vault "$name.$digest.dpapi"
    if (![IO.File]::Exists($dest)) {
      $encrypted=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')
      $file=[IO.File]::Open($dest,'CreateNew','Write','None')
      try { $file.Write($encrypted,0,$encrypted.Length); $file.Flush($true) } finally { $file.Dispose() }
    }
    $verified=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($dest),$null,'CurrentUser')
    if ([BitConverter]::ToString($hash.ComputeHash($verified)).Replace('-','') -ne $digest) { throw 'Archive integrity failed' }
    Write-Output "$name verified under current Windows profile"
  }
} finally { $hash.Dispose() }
