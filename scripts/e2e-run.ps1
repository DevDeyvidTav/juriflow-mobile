# E2E em camadas: integração RN → API produção → (opcional) Maestro no APK instalado
param([switch]$PrepareDevice)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..
. "$PSScriptRoot\load-e2e-env.ps1"

if ($PrepareDevice) {
  & "$PSScriptRoot\start-e2e-env.ps1"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "=== 1/3 Integração jest-expo (createClientApi + Multer) ===" -ForegroundColor Cyan
npm run test:integration
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (-not $env:TEST_EMAIL -or -not $env:TEST_PASSWORD) {
  Write-Host "TEST_EMAIL / TEST_PASSWORD não definidos — pulando smoke na API real." -ForegroundColor Yellow
  Write-Host "Defina as variáveis e rode: node scripts/verify-live-upload.mjs"
  exit 0
}

Write-Host "=== 2/3 Smoke na API de produção (cliente + PDF) ===" -ForegroundColor Cyan
node scripts/verify-live-upload.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (-not (Get-Command maestro -ErrorAction SilentlyContinue)) {
  Write-Host "=== 3/3 Maestro não instalado — E2E visual no aparelho ===" -ForegroundColor Yellow
  Write-Host "Instale: https://maestro.mobile.dev/docs/getting-started/installation"
  Write-Host "Depois: maestro test .maestro/cadastro-com-anexo.yaml -e TEST_EMAIL=`$env:TEST_EMAIL -e TEST_PASSWORD=`$env:TEST_PASSWORD"
  exit 0
}

$adb = (adb devices | Select-String "device$" | Select-Object -First 1)
if (-not $adb) {
  Write-Host "Nenhum emulador/dispositivo ADB — pulando Maestro." -ForegroundColor Yellow
  exit 0
}

Write-Host "=== 3/3 Maestro no dispositivo ===" -ForegroundColor Cyan
& "$PSScriptRoot\wake-e2e-device.ps1"
maestro test .maestro/cadastro-com-anexo.yaml -e "TEST_EMAIL=$env:TEST_EMAIL" -e "TEST_PASSWORD=$env:TEST_PASSWORD"