param([switch]$ValidateOnly, [switch]$Homologation, [switch]$IncludeLocutor,
  [string]$OutputRoot)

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

$desktopOutput = if ($OutputRoot) { Join-Path $OutputRoot 'desktop' } elseif ($Homologation) { 'release-homologacao' } else { 'release' }
$locutorOutput = if ($OutputRoot) { Join-Path $OutputRoot 'locutor' } else { 'release-locutor' }

if ($Homologation) {
  & node scripts/build-housemix-pilot.mjs desktop
  if ($LASTEXITCODE -ne 0) { throw 'Offline Desktop renderer build failed.' }
  $pilotArgs = @('exec', 'electron-builder', '--', '--win', '--x64', '--publish', 'never',
    '-c.extraMetadata.offlinePilot=true',
    '-c.appId=br.com.nexobrasil.housemix.homologacao',
    '-c.productName=House Mix Desktop Homologacao',
    '-c.extraMetadata.productName=House Mix Desktop Homologacao',
    "-c.directories.output=$desktopOutput",
    '-c.win.artifactName=House-Mix-Desktop-Homologacao-${version}-Setup.${ext}',
    '-c.nsis.perMachine=false',
    '-c.nsis.createDesktopShortcut=false',
    '-c.nsis.createStartMenuShortcut=false',
    '-c.nsis.include=desktop/homologation-installer.nsh')
  & npm @pilotArgs --dir
  if ($LASTEXITCODE -ne 0) { throw "Homologation application packaging failed ($LASTEXITCODE)." }
  $unpacked = Join-Path $desktopOutput 'win-unpacked'
  & node scripts/verify-housemix-homologation.mjs "$unpacked/resources/app.asar"
  if ($LASTEXITCODE -ne 0) { throw 'Homologation archive failed verification.' }
  & npm @pilotArgs --prepackaged $unpacked
  if ($LASTEXITCODE -ne 0) { throw "Homologation installer packaging failed ($LASTEXITCODE)." }
  if (-not $IncludeLocutor) { return }
}

if (-not $Homologation) {
foreach ($file in @('NexoHubBridge.exe', 'Processing.NDI.Lib.x64.dll', 'Processing.NDI.Lib.Licenses.txt')) {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot "../desktop/runtime/ndi-bridge/$file"))) {
    throw "The integrated NDI runtime is incomplete: $file. Run scripts/bundle-ndi-bridge.ps1 first."
  }
}

$builderArguments = @('exec', 'electron-builder', '--', '--win', 'nsis', '--x64', '--publish', 'never', "-c.directories.output=$desktopOutput")
if ($hasCertificate) { $builderArguments += '-c.forceCodeSigning=true' }
& npm @builderArguments
if ($LASTEXITCODE -ne 0) { throw "Desktop packaging failed ($LASTEXITCODE)." }

if ($hasCertificate) {
  $files = @(
    Join-Path $desktopOutput 'win-unpacked/House Mix Desktop.exe'
    Get-ChildItem -LiteralPath $desktopOutput -Filter 'House-Mix-Desktop-*-Setup.exe' -File | ForEach-Object { $_.FullName }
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
}

# Build Locutor without the HMD native runtimes (NDI, local API, Node and database provisioner).
$locutorConfig = Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json
$locutorConfig.build.extraResources = @()
# Dedicated renderer; never copy HMD dist or its main process.
if ($Homologation) {
  $renderer = 'dist'
  & node scripts/build-housemix-pilot.mjs locutor
} else {
  $renderer = 'dist-locutor'
  & npm exec vite -- build --config vite.locutor.config.ts
}
if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$renderer/locutor.html")) { throw 'Locutor renderer build failed.' }
$locutorConfig.build.files = @(@{ from=$renderer; to='dist'; filter=@('**/*') }, 'desktop/locutor-main.cjs', 'desktop/locutor-preload.cjs', 'desktop/locutor-local-session.cjs', 'desktop/runtime.cjs', 'desktop/workstation-pairing.cjs', 'desktop/team-link.cjs', 'desktop/local-program-api.cjs', 'desktop/local-program-tls.cjs', 'desktop/local-journal-replica.cjs', 'desktop/lan-discovery.cjs', 'desktop/assets/locutor.ico', 'package.json')
$locutorConfig.build.extraResources = @($locutorConfig.build.extraResources | Where-Object { $_.to -ne 'runtime/postgres' })
$locutorConfig.build.win.icon = 'desktop/assets/locutor.ico'
$locutorConfig.build.nsis.installerIcon = 'desktop/assets/locutor.ico'
$locutorConfig.build.nsis.uninstallerIcon = 'desktop/assets/locutor.ico'
$locutorConfig.build.nsis.installerHeaderIcon = 'desktop/assets/locutor.ico'
$locutorConfigPath = Join-Path (Get-Location) ("electron-builder-locutor." + [Guid]::NewGuid().ToString('N') + ".generated.json")
$locutorConfig.build | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $locutorConfigPath -Encoding utf8
$locutorAppId = if ($Homologation) { 'br.com.nexobrasil.housemix.locutor.homologacao' } else { 'br.com.nexobrasil.housemix.locutor' }
$locutorName = if ($Homologation) { 'House Mix Locutor Homologacao' } else { 'House Mix - Locutor' }
$locutorPackage = if ($Homologation) { 'housemix-locutor-homologacao' } else { 'housemix-locutor' }
$locutorArtifact = if ($Homologation) { 'House-Mix-Locutor-Homologacao-${version}-Setup.${ext}' } else { 'House-Mix-Locutor-Standalone-${version}-Setup.${ext}' }
# Separate app ID, user data, installer and updater channel prevent HMD replacement.
$locutorArgs = @('exec','electron-builder','--','--config',$locutorConfigPath,'--win','nsis','--x64','--publish','never',
  "-c.appId=$locutorAppId","-c.productName=$locutorName",
  "-c.directories.output=$locutorOutput","-c.win.artifactName=$locutorArtifact",
  "-c.nsis.shortcutName=$locutorName",'-c.nsis.include=desktop/locutor-installer.nsh',
  '-c.publish.channel=locutor',"-c.extraMetadata.name=$locutorPackage",'-c.extraMetadata.main=desktop/locutor-main.cjs')
if ($Homologation) { $locutorArgs += '-c.nsis.perMachine=false' }
if ($hasCertificate) { $locutorArgs += '-c.forceCodeSigning=true' }
try {
  & npm @locutorArgs
  if ($LASTEXITCODE -ne 0) { throw "Locutor packaging failed ($LASTEXITCODE)." }
} finally { Remove-Item -LiteralPath $locutorConfigPath -ErrorAction SilentlyContinue }
& node scripts/verify-locutor-package.cjs (Join-Path $locutorOutput 'win-unpacked/resources/app.asar')
if ($LASTEXITCODE -ne 0) { throw 'Locutor isolation verification failed.' }
if (Test-Path -LiteralPath (Join-Path $locutorOutput 'win-unpacked/resources/runtime')) { throw "Locutor must not contain HMD native runtimes." }
$locutor = Get-ChildItem -LiteralPath $locutorOutput -Filter 'House-Mix-Locutor-*-Setup.exe' -File
if (-not $locutor) { throw 'Locutor installer missing.' }
$desktopInstaller = Get-ChildItem -LiteralPath $desktopOutput -Filter 'House-Mix-Desktop-*-Setup.exe' -File | Select-Object -First 1
if (-not $desktopInstaller -or ($locutor | Select-Object -First 1).Length -ge $desktopInstaller.Length) { throw 'Locutor installer must be smaller than the HMD installer.' }
if ($hasCertificate) {
  $locutorExecutable = Get-ChildItem -LiteralPath (Join-Path $locutorOutput 'win-unpacked') -Filter "$locutorName.exe" -File
  if (@($locutorExecutable).Count -ne 1) { throw 'Locutor executable missing for signature verification.' }
  foreach ($file in @($locutor) + @($locutorExecutable)) {
    $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
    if ($signature.Status -ne 'Valid' -or -not $signature.TimeStamperCertificate) { throw "Invalid Locutor signature: $file" }
  }
}
