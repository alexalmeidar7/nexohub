$ErrorActionPreference = 'Stop'
$archiveName = 'postgresql-17.12-3-windows-x64-binaries.zip'
$checksum = '6ae2465747d38647b156ad2465b16a3e463e88e4b22bd8e154333144c7b04ef4'
$workspace = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$runtime = Join-Path $workspace 'desktop/runtime/postgres'
$marker = Join-Path $runtime 'archive.sha256'
$required = @('bin/initdb.exe', 'bin/pg_ctl.exe', 'bin/postgres.exe', 'bin/pg_dump.exe', 'bin/pg_restore.exe', 'share/postgresql.conf.sample')
if (Test-Path -LiteralPath $runtime) {
  if ((Test-Path -LiteralPath $marker) -and (Get-Content -Raw -LiteralPath $marker).Trim() -eq $checksum) {
    foreach ($file in $required) {
      if (-not (Test-Path -LiteralPath (Join-Path $runtime $file) -PathType Leaf)) { throw "Bundled PostgreSQL is incomplete: $file" }
    }
    return
  }
  throw 'An unknown PostgreSQL runtime is present. Preserve it separately before staging the pinned package.'
}
$staging = Join-Path (Split-Path -Parent $runtime) ('postgres-staging-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $staging -Force | Out-Null
$archive = Join-Path $staging $archiveName
try {
  Invoke-WebRequest -Uri "https://get.enterprisedb.com/postgresql/$archiveName" -OutFile $archive -TimeoutSec 300
  if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $checksum) { throw 'PostgreSQL archive checksum mismatch.' }
  Expand-Archive -LiteralPath $archive -DestinationPath $staging
  $package = Join-Path $staging 'pgsql'
  foreach ($file in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $package $file) -PathType Leaf)) { throw "PostgreSQL package is incomplete: $file" }
  }
  [IO.File]::WriteAllText((Join-Path $package 'archive.sha256'), $checksum)
  [IO.Directory]::Move($package, $runtime)
} finally {
  $resolved = (Resolve-Path -LiteralPath $staging).Path
  $parent = (Resolve-Path -LiteralPath (Split-Path -Parent $runtime)).Path
  if ($resolved.StartsWith($parent + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -and
      (Split-Path -Leaf $resolved) -match '^postgres-staging-[a-f0-9]{32}$') {
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}
