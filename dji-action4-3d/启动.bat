@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   DJI Osmo Action 4 - 3D teardown demo
echo   serving: %CD%
echo   open:    http://127.0.0.1:8932/dji-action4-skeleton.html
echo.
echo   (close the server window to stop)
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo   python not found - opening the html file directly.
  start "" "dji-action4-skeleton.html"
  exit /b
)

start "DJI Action 4 - local server" /min cmd /c "python -m http.server 8932 --bind 127.0.0.1"
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8932/dji-action4-skeleton.html"
exit /b
