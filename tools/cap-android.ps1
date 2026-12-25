Set-Location D:\opencode\money-app
npx cap add android 2>&1 | Select-Object -Last 10
Write-Host '--- sync ---'
npx cap sync android 2>&1 | Select-Object -Last 10