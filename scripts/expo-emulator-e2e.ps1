# Fluxo E2E no Expo Go (emulador) — login, cadastro, anexo, fila.
$ErrorActionPreference = "Stop"
$clientName = "TESTE EXPO FLUXO $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss')"
$cpfDigits = -join ((1..11) | ForEach-Object { Get-Random -Maximum 10 })
$comment = "Teste automático Expo Cursor — cadastro completo com anexo."
$email = $env:TEST_EMAIL
$password = $env:TEST_PASSWORD
if (-not $email -or -not $password) { throw "Defina TEST_EMAIL e TEST_PASSWORD" }

function Tap([int]$x, [int]$y) { adb shell input tap $x $y | Out-Null }
function Key([int]$code) { adb shell input keyevent $code | Out-Null }
function Text([string]$s) { adb shell input text $s | Out-Null }
function Wait([int]$s) { Start-Sleep -Seconds $s }
function DumpUi {
  adb shell uiautomator dump /sdcard/ui.xml | Out-Null
  adb pull /sdcard/ui.xml "$PSScriptRoot\..\tests\integration\ui-dump.xml" 2>$null | Out-Null
  node "$PSScriptRoot\parse-ui-dump.mjs" "$PSScriptRoot\..\tests\integration\ui-dump.xml"
}

Write-Host "Cliente de teste: $clientName"
Write-Host "CPF: $cpfDigits"

adb shell am start -a android.intent.action.VIEW -d "exp://192.168.0.5:8081" | Out-Null
Wait 8

# Login
Tap 541 1294
Wait 1
Key 123; foreach ($i in 1..40) { Key 67 }
Text "deyvid%40devdeyvid.com.br"
Wait 1
Tap 541 1498
Wait 1
adb shell cmd clipboard set-text "$password"
Key 279
Wait 1
Tap 540 1645
Wait 8

# Scroll e campos obrigatórios (coordenadas após login no Pixel 7a)
Tap 541 450
Wait 1
DumpUi | Out-Null

# Nome completo — rolar até campo
for ($i = 0; $i -lt 3; $i++) { adb shell input swipe 540 1800 540 600 400 | Out-Null; Wait 1 }

DumpUi | Select-String "Nome completo|CPF|Guardar|Tipo de benef"