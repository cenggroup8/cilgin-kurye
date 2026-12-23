@echo off
rem Windows: cift tiklayin. Kapatmak icin pencerede Ctrl+C.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js bulunamadi. https://nodejs.org adresinden Node 24 LTS kurun.
  pause
  exit /b 1
)
node demo.mjs %*
set "demo_exit=%errorlevel%"
pause
exit /b %demo_exit%
