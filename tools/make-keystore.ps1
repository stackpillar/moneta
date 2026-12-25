## Creates the upload keystore for a Play Store release.
## Run once. The key and its passwords are yours: nowhere else stores them.
param(
    [string]$Alias = 'moneta-upload',
    [string]$Store = 'D:\opencode\moneta-upload.keystore',
    [string]$PropsFile = 'D:\opencode\money-app\android\keystore.properties'
)

$ErrorActionPreference = 'Stop'

$keytool = Get-ChildItem -Path 'D:\opencode\jdk-21' -Recurse -Filter 'keytool.exe' -ErrorAction SilentlyContinue |
    Select-Object -First 1
if (-not $keytool) {
    Write-Host 'keytool was not found under D:\opencode\jdk-21 — install a JDK first.'
    exit 1
}
if (Test-Path $Store) {
    Write-Host "A keystore already exists at $Store — leaving it alone."
    exit 0
}

Write-Host "Creating an upload keystore at $Store"
Write-Host 'You will be asked for a password. Keep it somewhere safe: losing it means a new upload key, which Google has to reset.'
& $keytool.FullName -genkeypair -v -keystore $Store -alias $Alias -keyalg RSA -keysize 2048 -validity 10000

if (-not (Test-Path $Store)) { Write-Host 'The keystore was not created.'; exit 1 }

$pass = Read-Host -AsSecureString 'Store password (used again for the key password)' | ConvertFrom-SecureString -AsPlainText
$prop = @(
    "storeFile=$Store",
    "storePassword=$pass",
    "keyAlias=$Alias",
    "keyPassword=$pass"
) -join "`r`n"
Set-Content -Path $PropsFile -Value $prop -Encoding UTF8

Write-Host ''
Write-Host "Wrote $PropsFile"
Write-Host ''
Write-Host 'Next, for Play:'
Write-Host '  1. node tools\build-apk.ps1 with the release build type, or:'
Write-Host '     cd android && .\gradlew.bat bundleRelease'
Write-Host '  2. The signed AAB appears at android\app\build\outputs\bundle\release\'
Write-Host '  3. Upload it in Play Console → Internal testing.'
Write-Host '     Play App Signing re-signs it for distribution, so you keep the upload key.'
Write-Host ''
Write-Host 'Keep two things safe: the keystore file and keystore.properties. Neither is committed anywhere.'