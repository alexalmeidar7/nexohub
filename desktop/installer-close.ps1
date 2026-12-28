# Closes every House Mix program that runs from the installation folder: the window, the local API and the local
# database, which stay open in the background. Nothing else on the computer is closed, the vMix included.
# Win32_Process shows the path of 64-bit programs even to a 32-bit PowerShell; Get-Process does not.
param([Parameter(Mandatory = $true)][string]$Folder)
$ErrorActionPreference = 'SilentlyContinue'
$root = $Folder.TrimEnd('\') + '\'
# Going back to a kept version runs the installer from this folder: it must not close itself.
$kept = $root + 'versoes-guardadas\'
function Get-Open {
  @(Get-CimInstance -ClassName Win32_Process | Where-Object {
    $_.ExecutablePath -and $_.ProcessId -ne $PID -and $_.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and
    -not $_.ExecutablePath.StartsWith($kept, [StringComparison]::OrdinalIgnoreCase) })
}
$open = Get-Open
# First who starts the others again, then the database, closed the right way.
foreach ($p in $open) { if ($p.Name -ne 'postgres.exe') { Stop-Process -Id $p.ProcessId -Force } }
foreach ($p in $open) {
  if ($p.Name -eq 'postgres.exe' -and $p.CommandLine -match '\s-D\s+(?:"([^"]+)"|(\S+))') {
    $data = if ($Matches[1]) { $Matches[1] } else { $Matches[2] }
    $control = Join-Path (Split-Path -Parent $p.ExecutablePath) 'pg_ctl.exe'
    if (Test-Path -LiteralPath $control) { & $control stop -D $data -m fast -w -t 20 | Out-Null }
  }
}
for ($n = 0; $n -lt 20; $n++) {
  $open = Get-Open
  if ($open.Count -eq 0) { exit 0 }
  foreach ($p in $open) { Stop-Process -Id $p.ProcessId -Force }
  Start-Sleep -Milliseconds 500
}
foreach ($p in $open) { 'Ainda aberto: ' + $p.Name }
exit 1
