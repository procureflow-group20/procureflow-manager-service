@echo off
REM ProcureFlow - starts auth, requests, manager, finance and the website (http://localhost:8080).
REM Keep this window open. Press Ctrl+C to stop everything.
title ProcureFlow (local)
cd /d "%~dp0procureflow-shared"
call node dev\start-all.js
echo.
pause
