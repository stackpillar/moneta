@echo off
REM The fast suites: everything except the three language gates, which render
REM the whole app seventeen times and are run separately at release time.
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
call :suite prose-test
call :suite nav-test
call :suite platform-test
call :suite platform2-test
call :suite notify-test
call :suite notify-native-test
call :suite desktop-notify-test
call :suite recurring-notify-test
call :suite biometric-test
call :suite desktop-auth-test

echo.
echo ------------------------------------------------------------
echo  !PASS! of !TOTAL! suites passed
echo ------------------------------------------------------------
exit /b 0

:suite
set /a TOTAL+=1
call npx electron tools\%1.js > "%TEMP%\%1.out" 2>&1
set R=FAILED
REM The exit code is the suite's own verdict. A zero exit is still checked
REM against the printed marker, because a detail object can contain
REM "ok": true while the suite as a whole failed -- that is exactly how a
REM failing platform2-test was reported as passed.
if errorlevel 1 goto :suite_report
findstr /c:"\"ok\": false" "%TEMP%\%1.out" >nul && (set R=FAILED) || set R=passed
:suite_report
if "!R!"=="passed" set /a PASS+=1
echo %1: !R!
if not "!R!"=="passed" findstr /c:"\"name\"" "%TEMP%\%1.out" | more +0
exit /b 0