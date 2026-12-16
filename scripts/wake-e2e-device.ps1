# Garante emulador acordado antes de Maestro/ADB UI (evita splash/launcher com tela bloqueada).
$serial = (adb devices | Select-String '^\S+\s+device$' | ForEach-Object { ($_ -split '\s+')[0] } | Select-Object -First 1)
if (-not $serial) { return }
adb -s $serial shell input keyevent KEYCODE_WAKEUP | Out-Null
adb -s $serial shell wm dismiss-keyguard | Out-Null