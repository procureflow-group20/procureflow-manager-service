@echo off
REM ProcureFlow - local setup (creates/repairs the .env files). Safe to run many times.
cd /d "%~dp0procureflow-shared"
call node dev\setup-local-env.js
echo.
pause
