@echo off
title Tat May Chu TechOps
cd /d "%~dp0"
echo ========================================
echo   Dang tat May chu TechOps...
echo ========================================
echo.
powershell -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*server.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>nul
echo Da tat tien trinh server.mjs thanh cong!
timeout /t 2 >nul

