@echo off
REM Runs every verification suite and reports a one-line result for each.
cd /d D:\opencode\money-app
setlocal enabledelayedexpansion
set PASS=0
set TOTAL=0

call :suite feature-check
call :suite theme-section-test
call :suite recurring-test
call :suite unpivot-test
call :suite palette-test
call :suite workbook-test
call :suite update-flow-test
call :suite goal-test
call :suite projects-test
call :suite formula-test
call :suite workbook-build-test
call :suite layout-click-test
call :suite excel-import-test
call :suite entry-safety-test
call :suite rename-safety-test
call :suite workbook-import-test
call :suite i18n-full-test
call :suite i18n-visual-test
call :suite i18n-notify-test
call :suite loan-effects-test
call :suite prose-test
call :suite nav-test
call :suite platform-test
call :suite platform2-test

echo.
echo ------------------------------------------------------------
echo  !PASS! of !TOTAL! suites passed
echo ------------------------------------------------------------
exit /b 0

:suite
set /a TOTAL+=1
call npx electron tools\%1.js > "%TEMP%\%1.out" 2>&1
set R=FAILED
findstr /c:"\"ok\": true" "%TEMP%\%1.out" >nul && set R=passed
if "!R!"=="passed" set /a PASS+=1
echo %1: !R!
if not "!R!"=="passed" findstr /c:"\"name\"" "%TEMP%\%1.out" | more +0
exit /b 0