# Builds the Android APK: refreshes www/, syncs, then assembles a debug APK.
Set-Location D:\opencode\money-app
$env:JAVA_HOME = 'D:\opencode\jdk-21'
$env:ANDROID_HOME = 'D:\opencode\android-sdk'
$env:ANDROID_SDK_ROOT = 'D:\opencode\android-sdk'
node D:\opencode\money-app\tools\build-mobile.js
Set-Location D:\opencode\money-app\android
.\gradlew.bat assembleDebug --no-daemon
$apk = 'D:\opencode\money-app\android\app\build\outputs\apk\debug\app-debug.apk'
if (Test-Path $apk) {
  Copy-Item $apk 'D:\opencode\money-app\dist\Moneta-debug.apk' -Force
  Write-Host "APK ready: $apk"
  Get-Item 'D:\opencode\money-app\dist\Moneta-debug.apk' | Select-Object Name, Length
} else {
  Write-Host 'APK NOT FOUND'
}