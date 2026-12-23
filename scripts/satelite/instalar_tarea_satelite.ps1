# Arma el entorno de Python (~\.potreros\venv-satelite) y registra la tarea "Satelite - Bajar verde (potreros)" (9:20, todos los dias).
# Correr una sola vez en la PC, desde PowerShell, despues del merge a main:
#   powershell -ExecutionPolicy Bypass -File C:\Users\Pedro\repos\potreros\scripts\satelite\instalar_tarea_satelite.ps1
# Es idempotente: si la tarea ya existe, la reemplaza.

$ErrorActionPreference = "Stop"
$nombre = "Satelite - Bajar verde (potreros)"
$repo = "C:\Users\Pedro\repos\potreros"
$script = Join-Path $repo "scripts\satelite\bajar_verde.py"
if (-not (Test-Path $script)) { throw "Falta el script en ${repo}: primero mergear la rama y actualizar main" }

$entorno = Join-Path $env:USERPROFILE ".potreros\venv-satelite"
$python = Join-Path $entorno "Scripts\python.exe"
if (-not (Test-Path $python)) {
    & (Get-Command python.exe -ErrorAction Stop).Source -m venv $entorno
    if ($LASTEXITCODE -ne 0) { throw "No se pudo crear el entorno de Python" }
}
& $python -m pip install --quiet --disable-pip-version-check --only-binary=:all: -r (Join-Path $repo "scripts\satelite\requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "No se pudieron instalar las librerias" }

# pythonw.exe no abre ventana
$accion = New-ScheduledTaskAction -Execute (Join-Path $entorno "Scripts\pythonw.exe") -Argument "`"$script`"" -WorkingDirectory $repo
$disparador = New-ScheduledTaskTrigger -Daily -At "09:20"
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $nombre -Action $accion -Trigger $disparador -Settings $config -Principal $principal -Force | Out-Null
Write-Host "Tarea registrada: $nombre (todos los dias a las 9:20)." -ForegroundColor Green
