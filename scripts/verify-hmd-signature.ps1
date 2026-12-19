[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Metadata,
    [Parameter(Mandatory)][string]$Version
)
$ErrorActionPreference = 'Stop'
$file = Get-Item -LiteralPath $Installer
if ($file.Name -cne "House-Mix-Desktop-$Version-Setup.exe") { throw 'Unexpected HMD filename' }
$signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
if ($signature.Status -ne 'Valid' -or $null -eq $signature.SignerCertificate) {
    throw "HMD signature rejected ($($signature.Status))"
}
if ($null -eq $signature.TimeStamperCertificate) { throw 'Missing Authenticode timestamp' }
$yaml = Get-Content -Raw -LiteralPath $Metadata
$hash = [System.Security.Cryptography.SHA512]::Create()
$stream = [System.IO.File]::OpenRead($file.FullName)
try { $digest = [Convert]::ToBase64String($hash.ComputeHash($stream)) }
finally { $stream.Dispose(); $hash.Dispose() }
foreach ($pair in @("version: $Version","path: $($file.Name)","sha512: $digest")) {
    if ($yaml -cnotmatch ("(?m)^" + [regex]::Escape($pair) + "\r?$")) { throw 'HMD signed binary and feed differ' }
}
Write-Output "Verified HMD $Version signature, timestamp and SHA-512"
