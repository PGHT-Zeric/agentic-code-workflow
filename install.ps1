# Installs aca from this folder (Windows PowerShell 5.1 or PowerShell 7).
# It only checks that Node.js exists, then runs `aca install`, which shows a plan and asks first.
# Pass options through: .\install.ps1 --hooks --agents cursor,codex   (see `aca install --help`)
# If scripts are blocked on your machine, use install.cmd instead.
$ErrorActionPreference = 'Stop'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  [Console]::Error.WriteLine('aca needs Node.js 20.19 or newer, and it was not found.')
  [Console]::Error.WriteLine('Install it from https://nodejs.org or run: winget install OpenJS.NodeJS.LTS')
  [Console]::Error.WriteLine('Then run this again.')
  exit 1
}

& node (Join-Path $PSScriptRoot 'bin\aca.mjs') install @args
exit $LASTEXITCODE
