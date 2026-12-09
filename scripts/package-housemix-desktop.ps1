param([switch]$ValidateOnly, [switch]$Homologation)

$ErrorActionPreference = 'Stop'
$hasCertificate = -not [string]::IsNullOrWhiteSpace($env:WIN_CSC_LINK)
if (-not $hasCertificate -and -not [string]::IsNullOrWhiteSpace($env:WIN_CSC_KEY_PASSWORD)) {
  throw 'Signing password configured without HMD_WINDOWS_CSC_LINK.'
}

if ($hasCertificate) {
  Write-Output 'Windows signing enabled. A valid signature is required before publishing.'
} else {
  # Preserve current releases until a verified company signing identity is set up.
  Write-Warning 'Windows signing is not configured. SmartScreen may show Unknown publisher. Configure HMD_WINDOWS_CSC_LINK and HMD_WINDOWS_CSC_KEY_PASSWORD.'
}
if ($ValidateOnly) { return }

if ($Homologation) {
  $pilotArgs = @('exec', 'electron-builder', '--', '--win', '--x64', '--publish', 'never',
    '-c.appId=br.com.nexobrasil.housemix.homologacao',
    '-c.productName=House Mix Desktop Homologacao',
    '-c.extraMetadata.productName=House Mix Desktop Homologacao',
    '-c.directories.output=release-homologacao',
    '-c.win.artifactName=House-Mix-Desktop-Homologacao-${version}-Setup.${ext}',
    '-c.nsis.perMachine=false',
    '-c.nsis.createDesktopShortcut=false',
    '-c.nsis.createStartMenuShortcut=false',
    '-c.nsis.include=desktop/homologation-installer.nsh')
  & npm @pilotArgs --dir
  if ($LASTEXITCODE -ne 0) { throw "Homologation application packaging failed ($LASTEXITCODE)." }
  $unpacked = 'release-homologacao/win-unpacked'
  & node scripts/verify-housemix-homologation.mjs "$unpacked/resources/app.asar"
  if ($LASTEXITCODE -ne 0) { throw 'Homologation archive failed verification.' }
  & npm @pilotArgs --prepackaged $unpacked
  if ($LASTEXITCODE -ne 0) { throw "Homologation installer packaging failed ($LASTEXITCODE)." }
  return
}

foreach ($file in @('NexoHubBridge.exe', 'Processing.NDI.Lib.x64.dll', 'Processing.NDI.Lib.Licenses.txt')) {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot "../desktop/runtime/ndi-bridge/$file"))) {
    throw "The integrated NDI runtime is incomplete: $file. Run scripts/bundle-ndi-bridge.ps1 first."
  }
}

$builderArguments = @('exec', 'electron-builder', '--', '--win', 'nsis', '--x64', '--publish', 'never')
if ($hasCertificate) { $builderArguments += '-c.forceCodeSigning=true' }
& npm @builderArguments
if ($LASTEXITCODE -ne 0) { throw "Desktop packaging failed ($LASTEXITCODE)." }

if ($hasCertificate) {
  $files = @(
    'release/win-unpacked/House Mix Desktop.exe'
    Get-ChildItem -LiteralPath 'release' -Filter 'House-Mix-Desktop-*-Setup.exe' -File | ForEach-Object { $_.FullName }
  )
  if ($files.Count -lt 2) { throw 'Signed installer was not generated.' }
  foreach ($file in $files) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing signed executable: $file" }
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne 'Valid') { throw "Invalid Windows signature: $file ($($signature.Status))" }
    if (-not $signature.TimeStamperCertificate) { throw "Missing signature timestamp: $file" }
    Write-Output "Verified signed executable: $file"
  }
}

# Build Locutor without the HMD native runtimes (NDI, local API, Node and database provisioner).
$locutorConfig = Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json
$locutorConfig.build.extraResources = @()
# Dedicated renderer; never copy HMD dist or its main process.
& npm exec vite -- build --config vite.locutor.config.ts
if ($LASTEXITCODE -ne 0 -or -not (Test-Path 'dist-locutor/locutor.html')) { throw 'Locutor renderer build failed.' }
$locutorConfig.build.files = @(@{ from='dist-locutor'; to='dist'; filter=@('**/*') }, 'desktop/locutor-main.cjs', 'desktop/locutor-preload.cjs', 'desktop/runtime.cjs', 'desktop/assets/locutor.ico', 'package.json')
$locutorConfig.build.win.icon = 'desktop/assets/locutor.ico'
$locutorConfig.build.nsis.installerIcon = 'desktop/assets/locutor.ico'
$locutorConfig.build.nsis.uninstallerIcon = 'desktop/assets/locutor.ico'
$locutorConfig.build.nsis.installerHeaderIcon = 'desktop/assets/locutor.ico'
$locutorConfigPath = Join-Path (Get-Location) "electron-builder-locutor.generated.json"
$locutorConfig.build | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $locutorConfigPath -Encoding utf8
# Separate app ID, user data, installer and updater channel prevent HMD replacement.
$locutorArgs = @('exec','electron-builder','--','--config',$locutorConfigPath,'--win','nsis','--x64','--publish','never',
  '-c.appId=br.com.nexobrasil.housemix.locutor','-c.productName=House Mix - Locutor',
  '-c.directories.output=release-locutor','-c.win.artifactName=House-Mix-Locutor-Standalone-${version}-Setup.${ext}',
  '-c.nsis.shortcutName=House Mix - Locutor','-c.nsis.include=desktop/locutor-installer.nsh',
  '-c.publish.channel=locutor','-c.extraMetadata.name=housemix-locutor','-c.extraMetadata.main=desktop/locutor-main.cjs')
if ($hasCertificate) { $locutorArgs += '-c.forceCodeSigning=true' }
try {
  & npm @locutorArgs
  if ($LASTEXITCODE -ne 0) { throw "Locutor packaging failed ($LASTEXITCODE)." }
} finally { Remove-Item -LiteralPath $locutorConfigPath -ErrorAction SilentlyContinue }
& node scripts/verify-locutor-package.cjs
if ($LASTEXITCODE -ne 0) { throw 'Locutor isolation verification failed.' }
if (Test-Path -LiteralPath "release-locutor/win-unpacked/resources/runtime") { throw "Locutor must not contain HMD native runtimes." }
$locutor = Get-ChildItem -LiteralPath 'release-locutor' -Filter 'House-Mix-Locutor-*-Setup.exe' -File
if (-not $locutor) { throw 'Locutor installer missing.' }
$desktopInstaller = Get-ChildItem -LiteralPath 'release' -Filter 'House-Mix-Desktop-*-Setup.exe' -File | Select-Object -First 1
if (-not $desktopInstaller -or ($locutor | Select-Object -First 1).Length -ge $desktopInstaller.Length) { throw 'Locutor installer must be smaller than the HMD installer.' }
if ($hasCertificate) {
  $locutorExecutable = Get-ChildItem -LiteralPath 'release-locutor/win-unpacked' -Filter 'House Mix - Locutor.exe' -File
  if (@($locutorExecutable).Count -ne 1) { throw 'Locutor executable missing for signature verification.' }
  foreach ($file in @($locutor) + @($locutorExecutable)) {
    $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
    if ($signature.Status -ne 'Valid' -or -not $signature.TimeStamperCertificate) { throw "Invalid Locutor signature: $file" }
  }
}
