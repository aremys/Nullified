# Copies HELIUS_API_KEY from .env into the linked Netlify project's production environment,
# without printing the key. Run from anywhere:  .\scripts\set-netlify-env.ps1
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
Write-Host "Project folder: $root" -ForegroundColor Cyan

$line = Get-Content (Join-Path $root '.env') | Where-Object { $_ -match '^\s*HELIUS_API_KEY\s*=' } | Select-Object -First 1
if (-not $line) { Write-Host "HELIUS_API_KEY not found in .env" -ForegroundColor Red; exit 1 }
$key = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
if (-not $key) { Write-Host "HELIUS_API_KEY in .env is empty" -ForegroundColor Red; exit 1 }

npx netlify env:set HELIUS_API_KEY $key --secret --context production
Write-Host "Variables now set for production:" -ForegroundColor Cyan
npx netlify env:list --context production
