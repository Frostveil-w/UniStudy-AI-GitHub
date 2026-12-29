@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set "NEXT_TELEMETRY_DISABLED=1"
where.exe node.exe >nul 2>nul
if errorlevel 1 goto neednode
node.exe --version
node.exe -e "var v=process.versions.node.split('.');process.exit(+v[0]>24||(+v[0]===24&&+v[1]>=15)?0:1)"
if errorlevel 1 goto neednode
where.exe npm.cmd >nul 2>nul
if errorlevel 1 goto neednode
node.exe scripts\launch.mjs
if errorlevel 1 goto failed
exit /b 0
:neednode
echo 需要 Node.js 24.15 或更高版本及 npm。请安装 Node.js 24.x 最新版后重新打开此窗口。
echo https://nodejs.org/
:failed
pause
exit /b 1
