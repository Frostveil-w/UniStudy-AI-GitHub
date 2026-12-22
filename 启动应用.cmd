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
set "REBUILD="
if not exist "node_modules\next\dist\bin\next" set "REBUILD=1"
rem 从旧版覆盖更新时，移除旧依赖树里的第二份公式渲染库。
if exist "node_modules\micromark-extension-math\node_modules\katex\package.json" set "REBUILD=1"
if defined REBUILD (
  echo 正在安装依赖，请保持网络连接...
  call npm.cmd ci
  if errorlevel 1 goto failed
)
if not exist "public\pdfjs\build\pdf.worker.min.mjs" "%NODE_BIN%" scripts\assets.mjs
if errorlevel 1 goto failed
if not exist ".next\BUILD_ID" set "REBUILD=1"
if defined REBUILD (
  echo 正在构建工作台，请稍候...
  "%NODE_BIN%" node_modules\next\dist\bin\next build --webpack
  if errorlevel 1 goto failed
)
"%NODE_BIN%" scripts\start.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
pause
exit /b 1
:neednode
echo 请先安装 Node.js 24.15 或更新的 24.x 版本及 npm，并检查依赖安装结果。
pause
exit /b 1
