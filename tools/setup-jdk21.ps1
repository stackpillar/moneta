Set-Location D:\opencode\money-app
$zip = "$env:TEMP\jdk21.zip"
$jdk = 'D:\opencode\jdk-21'
Write-Host '== downloading Temurin JDK 21 =='
if (-not (Test-Path $zip)) {
  Invoke-WebRequest -Uri 'https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse' -OutFile $zip -UseBasicParsing
}
Write-Host '== extracting =='
if (-not (Test-Path "$jdk\bin\java.exe")) {
  Expand-Archive -Path $zip -DestinationPath 'D:\opencode\jdk-21-tmp' -Force
  $inner = Get-ChildItem 'D:\opencode\jdk-21-tmp' -Directory | Select-Object -First 1
  Move-Item -Force $inner.FullName $jdk
  Remove-Item -Recurse -Force 'D:\opencode\jdk-21-tmp' -ErrorAction SilentlyContinue
}
Write-Host "== jdk ready: $jdk =="
& "$jdk\bin\java.exe" -version 2>&1