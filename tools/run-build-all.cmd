@echo off
REM Rebuilds everything: Android APK, Windows exe, and the standalone Moneta.html.
cd /d D:\opencode\money-app
echo [1/3] Android APK ...
powershell -NoProfile -ExecutionPolicy Bypass -File D:\opencode\money-app\tools\build-apk.ps1
echo.
echo [2/3] Windows app + standalone HTML ...
node D:\opencode\money-app\tools\build-all.js
echo.
echo ============================================================
echo  Everything is rebuilt:
echo    dist\Moneta-debug.apk          ^(phone^)
echo    dist\Moneta-win32-x64\Moneta.exe  ^(PC^)
echo    Moneta.html                    ^(browser^)
echo ============================================================
pause