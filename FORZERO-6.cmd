@echo off
setlocal
cd /d "%~dp0"
node scripts/start-six.mjs --open
if errorlevel 1 pause
