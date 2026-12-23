@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo === Installation de MuaBook sur Cloudflare ===
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js manque : installation...
  winget install -e --id OpenJS.NodeJS.LTS
  echo.
  echo Fermez cette fenetre puis double-cliquez a nouveau sur ce fichier.
  pause
  exit /b
)
node cloudflare\installer.mjs
echo.
pause
