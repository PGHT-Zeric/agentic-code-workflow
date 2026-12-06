@echo off
rem Installs aca from this folder. Works in cmd and PowerShell, even where PowerShell scripts are blocked.
rem It only checks that Node.js exists, then runs `aca install`, which shows a plan and asks first.
rem Pass options through: install.cmd --hooks --agents cursor,codex   (see `aca install --help`)
where node >nul 2>nul
if errorlevel 1 (
  echo aca needs Node.js 20.19 or newer, and it was not found. 1>&2
  echo Install it from https://nodejs.org or run: winget install OpenJS.NodeJS.LTS 1>&2
  echo Then run this again. 1>&2
  exit /b 1
)
node "%~dp0bin\aca.mjs" install %*
exit /b %errorlevel%
