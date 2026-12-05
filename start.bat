@echo off
rem Air Dispatcher - double-click to start the booth server (Windows).
cd /d "%~dp0"
title Air Dispatcher

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(+process.versions.node.split('.')[0] >= 20 ? 0 : 1)"
if errorlevel 1 goto oldnode

if exist node_modules goto run
echo Installing dependencies - first run only, please wait...
call npm install
if errorlevel 1 goto failed

:run
call npm start
pause
exit /b 0

:nonode
echo Node.js is not installed. Install Node.js 20 or newer from https://nodejs.org and try again.
pause
exit /b 1

:oldnode
echo Node.js is too old. Install Node.js 20 or newer from https://nodejs.org and try again.
pause
exit /b 1

:failed
echo Installing dependencies failed. Check the internet connection and try again.
pause
exit /b 1
