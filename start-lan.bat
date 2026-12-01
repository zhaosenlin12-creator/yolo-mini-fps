@echo off
cd /d "%~dp0"
if not exist dist\index.html (
  echo [!] dist not found. Run: npm run build
  pause
  exit /b 1
)
node server/lan.js
pause
