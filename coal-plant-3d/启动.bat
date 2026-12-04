@echo off
setlocal EnableExtensions
pushd "%~dp0"
title 燃煤电厂 三维演示 - 本地预览

set "PORT=8000"
if not "%~1"=="" set "PORT=%~1"
set "URL=http://localhost:%PORT%/"

echo.
echo   ============================================================
echo     燃煤电厂 - 系统剖面与能量流（三维演示 / 本地预览）
echo   ============================================================
echo     项目目录：%CD%
echo     访问地址：%URL%
echo.
echo     用法：保持这个窗口开着。
echo           关掉这个黑窗口 = 停止服务，浏览器刷新就打不开了。
echo   ============================================================
echo.

rem ---------------------------------------------------------------
rem 0) 端口已经有服务在跑？那就不重复启动，直接开浏览器
rem    （用 TCP 连接探测，不依赖 WMI / 管理员权限）
rem ---------------------------------------------------------------
set "BUSY=0"
for /f "usebackq delims=" %%n in (`powershell -NoProfile -Command "try { $c = New-Object System.Net.Sockets.TcpClient; $c.Connect('127.0.0.1', %PORT%); $c.Close(); 1 } catch { 0 }" 2^>nul`) do set "BUSY=%%n"
if not "%BUSY%"=="0" (
  echo   [跳过启动] %PORT% 端口已经有服务在运行，直接打开浏览器。
  echo.
  echo   如果页面没有自动打开，请手动访问：%URL%
  call :open_browser
  ping -n 6 127.0.0.1 >nul
  popd
  exit /b 0
)

rem ---------------------------------------------------------------
rem 1) 找 Python 3（跳过 Windows 应用商店的 python 占位程序）
rem    注意用 call：万一 PATH 里是 .bat 形式的 python 包装器，
rem    不加 call 会把当前批处理顶掉。
rem ---------------------------------------------------------------
set "PYCMD="
for %%C in ("py -3" "python" "python3") do (
  if not defined PYCMD (
    call %%~C -c "import sys;sys.exit(0 if sys.version_info[0]>=3 else 1)" >nul 2>&1 && set "PYCMD=%%~C"
  )
)

rem ---------------------------------------------------------------
rem 2) 没有 Python 就找 Node
rem ---------------------------------------------------------------
set "NODECMD="
call node -e "process.exit(0)" >nul 2>&1 && set "NODECMD=node"

rem 调试/测试开关：PLANT_FORCE_RUNTIME=python|node|none
if /i "%PLANT_FORCE_RUNTIME%"=="node" goto :force_node
if /i "%PLANT_FORCE_RUNTIME%"=="none" goto :no_runtime

if defined PYCMD goto :run_python
if defined NODECMD if exist "tools\serve.js" goto :run_node
goto :no_runtime


:run_python
echo   [启动] 使用 Python 静态服务器：  %PYCMD%
echo   ------------------------------------------------------------
echo   浏览器会自动打开，请稍等 1-2 秒……
echo.
call :open_browser
%PYCMD% -m http.server %PORT% --bind 127.0.0.1
goto :server_stopped


:force_node
if not defined NODECMD goto :no_runtime
:run_node
echo   [启动] 使用 Node 静态服务器：  node tools\serve.js %PORT%
echo   ------------------------------------------------------------
echo   浏览器会自动打开，请稍等 1-2 秒……
echo.
call :open_browser
call node "tools\serve.js" %PORT%
goto :server_stopped


:no_runtime
echo   [提示] 这台电脑没有检测到 Python 3 或 Node.js。
echo.
echo   不用装任何东西也能看：本演示是纯前端离线页面，
echo   双击下面这个文件即可直接打开（推荐 Chrome / Edge）：
echo.
echo       %CD%\index.html
echo.
echo   现在就帮你打开：
call :open_browser_file
echo.
echo   若希望用 http://localhost 方式访问，安装任意一个即可：
echo     - Python 3  https://www.python.org/downloads/
echo     - Node.js   https://nodejs.org/
echo   （安装时勾选 "Add Python to PATH"）
echo.
pause
popd
exit /b 0


:open_browser
if defined PLANT_NO_OPEN exit /b 0
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Milliseconds 1200; Start-Process '%URL%'"
exit /b 0

:open_browser_file
if defined PLANT_NO_OPEN exit /b 0
start "" "%CD%\index.html"
exit /b 0


:server_stopped
echo.
echo   ------------------------------------------------------------
echo   本地服务已停止（端口 %PORT% 已释放）。
echo   ============================================================
popd
exit /b 0
