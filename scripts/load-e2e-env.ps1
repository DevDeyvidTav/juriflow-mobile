# Carrega TEST_EMAIL / TEST_PASSWORD de mobile/.env.e2e (não versionado).
$envFile = Join-Path (Split-Path $PSScriptRoot -Parent) '.env.e2e'
if (-not (Test-Path $envFile)) { return }
Get-Content $envFile | ForEach-Object {
  $line = $_.Trim()
  if (-not $line -or $line.StartsWith('#')) { return }
  $eq = $line.IndexOf('=')
  if ($eq -lt 1) { return }
  $name = $line.Substring(0, $eq).Trim()
  $value = $line.Substring($eq + 1).Trim().Trim('"').Trim("'")
  if ($name) { Set-Item -Path "Env:$name" -Value $value }
}