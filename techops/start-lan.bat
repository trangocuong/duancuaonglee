@echo off
title TechOps LAN
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Node.js 22 or newer is required.
 exit /b 1
)
node scripts\lan-launcher.mjs
exit /b %errorlevel%
