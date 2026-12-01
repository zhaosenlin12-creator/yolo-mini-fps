@echo off
rem ===========================================================================
rem  Dock Zero - one-click launcher (ASCII only on purpose: cmd.exe mangles
rem  UTF-8 batch files on Chinese Windows, see README for the Chinese notes).
rem
rem  Why this script exists:
rem    1) On dual-GPU laptops Chrome picks the Intel iGPU by default.
rem       1080p high quality: iGPU ~5 fps, GTX 1060 ~45 fps.
rem    2) Chrome uses Direct3D11 on Windows by default; that driver compiles
rem       the 77 shader programs one by one (~25 s). ANGLE Vulkan is parallel
rem       (~1 s) and renders the same image.
rem    3) If Chrome is already running, new GPU flags are forwarded to the old
rem       process and ignored. This script then opens a separate game profile.
rem ===========================================================================
setlocal
cd /d "%~dp0"

set "PORT=8300"
set "URL=http://127.0.0.1:%PORT%/"
set "GAME_PROFILE=%LOCALAPPDATA%\DockZeroChrome"
rem The local build uses base=/ (dist/ is the codebn.cn/zero/ build, whose
rem resources live under the /zero/ prefix and 404 if served from the root).
rem DIST_DIR tells tools/ops_entry.mjs where to put the entry pages.
set "DIST_DIR=dist-local"

rem ---------- 1) static server ----------
netstat -ano | findstr /R /C:":%PORT% .*LISTENING" >nul
if errorlevel 1 goto need_server
echo [1/2] Port %PORT% already has a server, reusing it.
goto open_browser

:need_server
if not exist "dist-local\index.html" goto build_first
goto spawn_server

:build_first
echo [1/2] No build output yet, running build...
call npm run build -- --base=/ --outDir=dist-local
if errorlevel 1 goto build_failed

:spawn_server
echo [1/2] Starting server on port %PORT%...
rem LAN_ROOT is set here (not inside the cmd /c string): "set X=Y && ..." in
rem cmd keeps the space before && as part of the value, and the server would
rem then look for a directory called "dist-local " (with a trailing space).
set "LAN_ROOT=dist-local"
start "dock-zero" /min cmd /c "node server\lan.js"
for /l %%i in (1,1,40) do (
  rem ping instead of timeout: "timeout" refuses to run when stdin is
  rem redirected ("Input redirection is not supported"), and then the wait
  rem loop spins through all 40 tries in a fraction of a second.
  ping -n 2 127.0.0.1 >nul
  netstat -ano | findstr /R /C:":%PORT% .*LISTENING" >nul && goto open_browser
)
echo Server did not start, check the dock-zero window for errors.
pause
exit /b 1

:build_failed
echo Build failed, run npm ci once in the repo first.
pause
exit /b 1

rem ---------- 2) browser ----------
:open_browser
echo [2/2] Opening %URL% with the discrete GPU + Vulkan...
set "CHROME="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
rem Edge is only a fallback when Chrome is missing: whichever of the two lines
rem above matched, this one must not overwrite it.
if not defined CHROME if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "CHROME=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
rem Edge gets its own profile dir so the two browsers do not fight over config.
echo "%CHROME%" | find /I "msedge.exe" >nul && set "GAME_PROFILE=%LOCALAPPDATA%\DockZeroEdge"
if not defined CHROME goto no_chrome

tasklist /FI "IMAGENAME eq chrome.exe" /NH 2>nul | find /I "chrome.exe" >nul
if errorlevel 1 goto launch_normal

echo     Chrome is running: opening a separate game profile so GPU flags apply.
echo     Game profile: %GAME_PROFILE%
start "" "%CHROME%" "--user-data-dir=%GAME_PROFILE%" --no-first-run --no-default-browser-check --force_high_performance_gpu --use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist "%URL%"
goto end

:launch_normal
start "" "%CHROME%" --force_high_performance_gpu --use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist "%URL%"
goto end

:no_chrome
echo Chrome / Edge not found, opening with the default browser.
start "" "%URL%"

:end
endlocal
