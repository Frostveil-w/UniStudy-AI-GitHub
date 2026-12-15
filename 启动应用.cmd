@echo off
chcp 65001 >nul
setlocal
rem 桌面服务仅监听回环地址。局域网入口在应用内按需开启。
cd /d "%~dp0"
set "NEXT_TELEMETRY_DISABLED=1"
set "NODE_BIN=node.exe"
where.exe node.exe >nul 2>nul
if errorlevel 1 goto neednode
where.exe npm.cmd >nul 2>nul
if errorlevel 1 goto neednode
"%NODE_BIN%" --version
if errorlevel 1 goto neednode
if not exist "node_modules\next\dist\bin\next" (
  call npm.cmd ci
  if errorlevel 1 goto neednode
)
if not exist "public\pdfjs\build\pdf.worker.min.mjs" "%NODE_BIN%" scripts\assets.mjs
if not exist ".next\BUILD_ID" (
  echo 正在首次构建，请稍候...
  "%NODE_BIN%" node_modules\next\dist\bin\next build --webpack
  if errorlevel 1 goto failed
)
echo UniStudy AI - http://127.0.0.1:3217
"%NODE_BIN%" node_modules\next\dist\bin\next start -H 127.0.0.1 -p 3217
if errorlevel 1 pause
exit /b
:failed
pause
exit /b 1
:neednode
echo 请先安装 Node.js 24.15 或更新的 24.x 版本及 npm，并检查依赖安装结果。
pause
exit /b 1
