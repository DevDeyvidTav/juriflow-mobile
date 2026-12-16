# Prepara emulador/dispositivo com o APK instalado (igual ao campo) + PDF para E2E.
# Uso: .\scripts\start-e2e-env.ps1
# Variáveis úteis: E2E_AVD_NAME, TEST_EMAIL, TEST_PASSWORD, E2E_APK_PATH, E2E_GITHUB_REPO
param(
  [string]$AvdName = $(if ($env:E2E_AVD_NAME) { $env:E2E_AVD_NAME } else { 'Pixel_7a_API_35' }),
  [string]$ApkPath = $(if ($env:E2E_APK_PATH) { $env:E2E_APK_PATH } else { '' }),
  [string]$GitHubRepo = $(if ($env:E2E_GITHUB_REPO) { $env:E2E_GITHUB_REPO } else { 'DevDeyvidTav/juriflow-mobile' }),
  [switch]$SkipEmulator,
  [switch]$SkipApkInstall
)

$ErrorActionPreference = 'Stop'
$MobileRoot = Split-Path $PSScriptRoot -Parent
Set-Location $MobileRoot
. (Join-Path $PSScriptRoot 'load-e2e-env.ps1')

function Get-SdkBinary($relativePath) {
  $roots = @(
    $env:ANDROID_HOME,
    $env:ANDROID_SDK_ROOT,
    (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
  ) | Where-Object { $_ -and (Test-Path $_) }
  foreach ($root in $roots) {
    $candidate = Join-Path $root $relativePath
    if (Test-Path $candidate) { return $candidate }
  }
  return $null
}

function Wait-ForDevice([int]$TimeoutSec = 180) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $lines = @(adb devices 2>$null | Select-String '^\S+\s+device$')
    if ($lines.Count -gt 0) { return $true }
    Start-Sleep -Seconds 3
  }
  return $false
}

Write-Host "=== JuriFlow E2E — ambiente instalado (APK) ===" -ForegroundColor Cyan

if (-not (Get-Command adb -ErrorAction SilentlyContinue)) {
  throw 'adb não está no PATH. Instale o Android SDK Platform-Tools ou abra o Android Studio.'
}

$connected = @(adb devices | Select-String '^\S+\s+device$')
if (-not $SkipEmulator -and $connected.Count -eq 0) {
  $emulator = Get-SdkBinary 'emulator\emulator.exe'
  if (-not $emulator) { throw 'emulator.exe não encontrado. Instale o Android Emulator no SDK Manager.' }
  $avds = & $emulator -list-avds 2>$null
  if ($avds -notcontains $AvdName) {
    throw "AVD '$AvdName' não existe. Crie no Device Manager ou defina E2E_AVD_NAME. Disponíveis: $($avds -join ', ')"
  }
  Write-Host "Iniciando emulador '$AvdName'..." -ForegroundColor Yellow
  Start-Process -FilePath $emulator -ArgumentList @('-avd', $AvdName) | Out-Null
}

if (-not (Wait-ForDevice)) {
  throw 'Nenhum dispositivo ADB respondeu a tempo. Ligue o emulador ou conecte o celular com depuração USB.'
}

adb wait-for-device | Out-Null
$serial = (adb devices | Select-String '^\S+\s+device$' | ForEach-Object { ($_ -split '\s+')[0] } | Select-Object -First 1)
Write-Host "Dispositivo: $serial" -ForegroundColor Green

if (-not $SkipApkInstall) {
  $cacheDir = Join-Path $env:TEMP 'juriflow-e2e'
  New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
  $targetApk = $ApkPath
  if (-not $targetApk) {
    $appJson = Get-Content (Join-Path $MobileRoot 'app.json') -Raw | ConvertFrom-Json
    $version = $appJson.expo.version
    $targetApk = Join-Path $cacheDir "juriflow-cadastro-$version.apk"
    if (-not (Test-Path $targetApk)) {
      $urls = @(
        "https://github.com/$GitHubRepo/releases/download/v$version/juriflow-cadastro.apk",
        "https://github.com/$GitHubRepo/releases/latest/download/juriflow-cadastro.apk"
      )
      $downloaded = $false
      foreach ($url in $urls) {
        try {
          Write-Host "Baixando APK: $url" -ForegroundColor Yellow
          Invoke-WebRequest -Uri $url -OutFile $targetApk -UseBasicParsing
          if ((Get-Item $targetApk).Length -gt 1MB) {
            $downloaded = $true
            break
          }
        } catch {
          Write-Host "  falhou: $($_.Exception.Message)" -ForegroundColor DarkYellow
        }
      }
      if (-not $downloaded -or -not (Test-Path $targetApk)) {
        throw "Não foi possível baixar o APK. Defina E2E_APK_PATH com o caminho de juriflow-cadastro.apk ou publique a release v$version."
      }
    } else {
      Write-Host "Usando APK em cache: $targetApk" -ForegroundColor DarkGray
    }
  }
  Write-Host "Instalando $targetApk ..." -ForegroundColor Yellow
  adb -s $serial install -r $targetApk
  if ($LASTEXITCODE -ne 0) { throw 'adb install falhou.' }
}

$fixture = Join-Path $MobileRoot 'tests\fixtures\e2e-rg.pdf'
if (-not (Test-Path $fixture)) { throw "Fixture ausente: $fixture" }
adb -s $serial push $fixture /sdcard/Download/e2e-rg.pdf | Out-Null
Write-Host "PDF em /sdcard/Download/e2e-rg.pdf" -ForegroundColor Green

Write-Host ""
Write-Host "Próximos passos:" -ForegroundColor Cyan
Write-Host "  1. Defina TEST_EMAIL e TEST_PASSWORD (conta de teste na API)."
if (-not (Get-Command maestro -ErrorAction SilentlyContinue)) {
  Write-Host "  2. Instale Maestro: https://maestro.mobile.dev/docs/getting-started/installation"
} else {
  Write-Host '  2. Rode: maestro test .maestro/cadastro-com-anexo.yaml -e TEST_EMAIL=$env:TEST_EMAIL -e TEST_PASSWORD=$env:TEST_PASSWORD'
}
Write-Host '  3. Ou: npm run test:e2e:all'
Write-Host ""
Write-Host "Pacote instalado: com.juriflow.cadastro (igual ao APK de campo)" -ForegroundColor Green