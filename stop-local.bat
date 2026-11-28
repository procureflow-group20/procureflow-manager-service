@echo off
REM ProcureFlow - stops anything running on ports 3000-3003 and 8080.
cd /d "%~dp0procureflow-shared"
call node dev\stop-all.js
echo.
pause
