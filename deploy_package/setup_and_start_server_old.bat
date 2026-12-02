@echo off
setlocal EnableExtensions

:: Pastikan working directory selalu berada di folder deploy_package
cd /d "%~dp0"

:: Cek apakah sudah dijalankan sebagai Administrator (diperlukan untuk MySQL service, ProgramData, dan Firewall)
net session >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo Meminta hak akses Administrator ^(Run as Administrator^)...
    powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo ============================================================================
echo   BCA x CitraLand Marathon 2026 - Setup ^& Start Central Server
echo ============================================================================
echo.

:: 1. Jalankan install_mysql.ps1
if not exist "%~dp0install_mysql.ps1" (
    echo [ERROR] File install_mysql.ps1 tidak ditemukan di "%~dp0"
    pause
    exit /b 1
)

echo [1/3] Menjalankan install_mysql.ps1...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install_mysql.ps1"
if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] install_mysql.ps1 gagal dijalankan ^(Kode Error: %ERRORLEVEL%^).
    pause
    exit /b %ERRORLEVEL%
)

echo.
:: 2. Jalankan configure_firewall.ps1
if not exist "%~dp0configure_firewall.ps1" (
    echo [ERROR] File configure_firewall.ps1 tidak ditemukan di "%~dp0"
    pause
    exit /b 1
)

echo [2/3] Menjalankan configure_firewall.ps1...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0configure_firewall.ps1"
if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] configure_firewall.ps1 gagal dijalankan ^(Kode Error: %ERRORLEVEL%^).
    pause
    exit /b %ERRORLEVEL%
)

echo.
:: 3. Buka central_server\central_server.exe
if not exist "%~dp0central_server\central_server.exe" (
    echo [ERROR] File central_server\central_server.exe tidak ditemukan!
    pause
    exit /b 1
)

:: Hentikan instance central_server.exe lama jika masih berjalan di background agar port 8787 tidak bentrok
tasklist /FI "IMAGENAME eq central_server.exe" 2>nul | find /I "central_server.exe" >nul
if %ERRORLEVEL% equ 0 (
    echo Menghentikan proses central_server.exe yang sedang berjalan sebelumnya...
    taskkill /F /IM central_server.exe >nul 2>&1
    timeout /t 1 /nobreak >nul
)

echo [3/3] Setup selesai! Menjalankan central_server\central_server.exe...
echo ============================================================================
echo.

cd /d "%~dp0central_server"
"%~dp0central_server\central_server.exe"

echo.
pause
