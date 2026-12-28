# Keeps this installer beside the two before it, so the station can go back to a previous version without internet.
param([Parameter(Mandatory = $true)][string]$Installer, [Parameter(Mandatory = $true)][string]$Folder, [Parameter(Mandatory = $true)][string]$Version, [int]$Keep = 3)
$ErrorActionPreference = 'Stop'
try {
  New-Item -ItemType Directory -Force -Path $Folder | Out-Null
  $target = Join-Path $Folder ("House-Mix-Desktop-$Version-Setup.exe")
  if ([IO.Path]::GetFullPath($Installer) -ne [IO.Path]::GetFullPath($target)) {
    Copy-Item -LiteralPath $Installer -Destination ($target + '.parte') -Force
    Move-Item -LiteralPath ($target + '.parte') -Destination $target -Force
  }
  Get-ChildItem -LiteralPath $Folder -Filter 'House-Mix-Desktop-*-Setup.exe' |
    Where-Object { $_.Name -match '^House-Mix-Desktop-(\d+\.\d+\.\d+)-Setup\.exe$' } |
    Sort-Object { [version]($_.Name -replace '^House-Mix-Desktop-|-Setup\.exe$', '') } -Descending |
    Select-Object -Skip $Keep | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
} catch { 'Versao nao guardada: ' + $_.Exception.Message }
exit 0
