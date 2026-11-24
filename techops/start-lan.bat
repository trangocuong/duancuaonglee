@echo off
title TechOps LAN Server (Tu dong cap nhat code)
cd /d "%~dp0"

echo ==================================================================
echo   Dang khoi dong May chu TechOps mang LAN noi bo...
echo   Che do: Tu dong cap nhat code (Hot-Reload) + Tu phuc hoi
echo ==================================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js tren may tinh nay!
    echo Vui long cai dat Node.js phien ban 22 tro len de chay may chu.
    echo.
    pause
    exit /b 1
)

:loop
echo [%date% %time%] May chu dang chay... (Sua code se tu reload)
node --watch server.mjs

echo.
echo [THONG BAO] May chu da dung lai. Dang tu dong khoi dong lai sau 2 giay...
timeout /t 2 >nul
goto loop
