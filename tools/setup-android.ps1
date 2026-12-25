# Install the Android command-line tools and the packages Capacitor needs.
$ErrorActionPreference = 'Stop'
$sdkRoot = 'D:\opencode\android-sdk'
$zip = "$env:TEMP\android-cmdline-tools.zip"

Write-Host '== downloading command line tools =='
if (-not (Test-Path $zip)) {
  Invoke-WebRequest -Uri 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip' -OutFile $zip -UseBasicParsing
}

Write-Host '== extracting =='
New-Item -ItemType Directory -Force -Path $sdkRoot | Out-Null
if (-not (Test-Path "$sdkRoot\cmdline-tools\latest\bin\sdkmanager.bat")) {
  Expand-Archive -Path $zip -DestinationPath "$sdkRoot\tmp" -Force
  New-Item -ItemType Directory -Force -Path "$sdkRoot\cmdline-tools" | Out-Null
  Move-Item -Force "$sdkRoot\tmp\cmdline-tools" "$sdkRoot\cmdline-tools\latest"
  Remove-Item -Recurse -Force "$sdkRoot\tmp" -ErrorAction SilentlyContinue
}

$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$sdk = "$sdkRoot\cmdline-tools\latest\bin\sdkmanager.bat"

Write-Host '== accepting licenses =='
'y' | & $sdk --licenses 2>&1 | Select-Object -Last 3

Write-Host '== installing packages =='
'y' | & $sdk 'platform-tools' 'platforms;android-34' 'build-tools;34.0.0' 2>&1 | Select-Object -Last 5

Write-Host "== done: $sdkRoot =="
Get-ChildItem $sdkRoot -Name