# Q1: lo ejecuta la tarea programada "AdminOps - prueba del exe en modo tecnico" (elevada, sin UAC) para la segunda
# pasada de tests/exe/exe.mjs. La instala `node tests/exe/exe.mjs --preparar-tecnico` (un UAC, una vez) en
# C:\ProgramData\AdminOps-prueba, carpeta que solo pueden cambiar los administradores.
#
# Lee el pedido de %LOCALAPPDATA%\AdminOps-prueba\pedido.json (de hace menos de 2 min) y contesta en respuesta.txt:
#   {"accion":"abrir","carpeta":"...\Temp\adminops-exe-XXXXXX","exe":"...\AdminOps.exe","puerto":9xxx} -> "pid <n>"
#   {"accion":"cerrar","carpeta":"..."} -> espera 10 s a que se cierre solo y contesta "quedaban <adminops> <webview2>"
#     (y cierra a la fuerza lo que quede)
# Solo acepta un AdminOps.exe dentro de una carpeta adminops-exe-* de %TEMP% de esta cuenta.
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'AdminOps-prueba'
$pedido = Join-Path $dir 'pedido.json'
$respuesta = Join-Path $dir 'respuesta.txt'
function Responder([string]$t) { [IO.File]::WriteAllText($respuesta, $t) }
try {
  $f = Get-Item -LiteralPath $pedido
  if (((Get-Date) - $f.LastWriteTime).TotalSeconds -gt 120) { throw 'el pedido tiene mas de 2 minutos' }
  $p = [IO.File]::ReadAllText($pedido) | ConvertFrom-Json
  Remove-Item -LiteralPath $pedido -Force

  $temp = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
  $carpeta = [IO.Path]::GetFullPath([string]$p.carpeta).TrimEnd('\')
  if (-not $carpeta.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase)) { throw 'la carpeta no esta en TEMP' }
  if ($carpeta.Substring($temp.Length) -notmatch '^adminops-exe-[A-Za-z0-9]+$') { throw 'la carpeta no es de la prueba' }
  $dentro = $carpeta + '\'
  $mios = { @(Get-CimInstance Win32_Process -Filter "Name='AdminOps.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dentro, [StringComparison]::OrdinalIgnoreCase) }) }
  $vistas = { @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($carpeta, [StringComparison]::OrdinalIgnoreCase) -ge 0 }) }

  if ($p.accion -eq 'abrir') {
    $exe = [IO.Path]::GetFullPath([string]$p.exe)
    if (-not $exe.StartsWith($dentro, [StringComparison]::OrdinalIgnoreCase) -or (Split-Path -Leaf $exe) -ne 'AdminOps.exe') { throw 'solo se abre AdminOps.exe de la carpeta de la prueba' }
    # El pedido no elige los argumentos del navegador (podria meter cualquiera al proceso elevado): solo el puerto de
    # depuracion, un numero del rango de la prueba. Los demas son los de tauri.conf.json (additionalBrowserArgs).
    $puerto = [int]$p.puerto
    if ($puerto -lt 9300 -or $puerto -gt 9799) { throw 'puerto fuera del rango de la prueba' }
    [Environment]::SetEnvironmentVariable('WEBVIEW2_USER_DATA_FOLDER', (Join-Path $carpeta 'webview2'), 'Process')
    [Environment]::SetEnvironmentVariable('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS', "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=$puerto", 'Process')
    [Environment]::SetEnvironmentVariable('ADMINOPS_NO_ROCKET_BEHIND', '1', 'Process')
    $proc = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru
    Responder "pid $($proc.Id)"
  } elseif ($p.accion -eq 'cerrar') {
    $t0 = Get-Date
    while (((Get-Date) - $t0).TotalSeconds -lt 10 -and (((& $mios).Count + (& $vistas).Count) -gt 0)) { Start-Sleep -Milliseconds 500 }
    $a = & $mios
    $w = & $vistas
    Responder "quedaban $($a.Count) $($w.Count)"
    foreach ($x in @($a) + @($w)) { Stop-Process -Id $x.ProcessId -Force -ErrorAction SilentlyContinue }
  } else {
    throw 'accion desconocida'
  }
} catch {
  Responder "error $($_.Exception.Message)"
}
