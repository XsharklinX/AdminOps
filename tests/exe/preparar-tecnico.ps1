# Q1: instala (o quita, con -Quitar) la tarea programada de la pasada en modo tecnico de la prueba del .exe.
# Se ejecuta elevado (un UAC) desde `node tests/exe/exe.mjs --preparar-tecnico` / `--quitar-tecnico`.
# -Usuario: la cuenta que lanza la prueba (la tarea corre como ella, elevada, en su sesion).
param([string]$Origen, [string]$Usuario, [switch]$Quitar)
$ErrorActionPreference = 'Stop'
$nombre = 'AdminOps - prueba del exe en modo tecnico'
$dest = Join-Path $env:ProgramData 'AdminOps-prueba'
if ($Quitar) {
  Unregister-ScheduledTask -TaskName $nombre -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue
  exit 0
}
# Carpeta nueva cada vez (si ya existia, la pudo crear otra cuenta y seguir siendo su duena). Solo los
# administradores y SYSTEM pueden cambiar el lanzador; los usuarios, leerlo.
if (Test-Path -LiteralPath $dest) {
  & icacls.exe $dest /setowner '*S-1-5-32-544' /T /C /Q | Out-Null
  & icacls.exe $dest /reset /T /C /Q | Out-Null
  Remove-Item -LiteralPath $dest -Recurse -Force
}
New-Item -ItemType Directory -Path $dest | Out-Null
& icacls.exe $dest /setowner '*S-1-5-32-544' | Out-Null
& icacls.exe $dest /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
$script = Join-Path $dest 'lanzar.ps1'
Copy-Item -LiteralPath $Origen -Destination $script
& icacls.exe $script /setowner '*S-1-5-32-544' | Out-Null
$accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$quien = New-ScheduledTaskPrincipal -UserId $Usuario -LogonType Interactive -RunLevel Highest
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances Queue
Register-ScheduledTask -TaskName $nombre -Action $accion -Principal $quien -Settings $ajustes -Description 'Abre AdminOps elevado para la prueba del .exe en modo tecnico (tests/exe/exe.mjs --tecnico). Quitar: node tests/exe/exe.mjs --quitar-tecnico' -Force | Out-Null
