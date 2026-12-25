@echo off
REM Rebuilds the Android APK with every current change in it.
cd /d D:\opencode\money-app
powershell -NoProfile -ExecutionPolicy Bypass -File D:\opencode\money-app\tools\build-apk.ps1
echo.
echo ============================================================
echo  APK ready at:  dist\Moneta-debug.apk
echo  Copy that file to your phone and install over the old one.
echo ============================================================
pause