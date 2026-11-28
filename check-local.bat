@echo off
REM ProcureFlow - checks that the website and all four services answer.
REM Optional login test: run   set PF_PASSWORD=your-demo-password   first in a Command Prompt.
cd /d "%~dp0procureflow-shared"
call node dev\check-local.js
echo.
pause
