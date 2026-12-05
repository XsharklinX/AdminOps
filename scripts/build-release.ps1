# Compila la versión final y la empaqueta en release\v<versión>\.
# Uso: npm run build:release
#
# Rust incrusta en el .exe las rutas de compilación (para los mensajes de
# pánico), p. ej. C:\Users\<tu-usuario>\.cargo\... Se sustituyen por rutas
# genéricas para no distribuir datos del equipo de desarrollo.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$remap = @(
  "--remap-path-prefix=$root=adminops",
  "--remap-path-prefix=$env:USERPROFILE=~"
)
if ($env:CARGO_HOME) { $remap += "--remap-path-prefix=$env:CARGO_HOME=cargo" }
$env:RUSTFLAGS = (@($env:RUSTFLAGS) + $remap | Where-Object { $_ }) -join ' '

Push-Location $root
try {
  # Pruebas de los scripts del catálogo: ninguno sigue enlaces, todos compilan en PowerShell y los de
  # carpetas del usuario funcionan sobre un perfil falso (unos segundos). Si fallan, no se compila.
  Push-Location (Join-Path $root 'src-tauri')
  try {
    cargo test --lib -q tweaks::script_checks
    if ($LASTEXITCODE) { throw "Las pruebas de los scripts del catálogo fallaron ($LASTEXITCODE)" }
  } finally {
    Pop-Location
  }
  # AdminOps Barra (barra/): lo que arranca con Windows para abrir la barra. Va antes que tauri build: el instalador
  # NSIS lo incluye desde src-tauri\target\release (ver src-tauri\nsis\hooks.nsh).
  $env:CARGO_TARGET_DIR = Join-Path $root 'src-tauri\target'
  Push-Location (Join-Path $root 'barra')
  try {
    cargo build --release
    if ($LASTEXITCODE) { throw "AdminOps Barra no compiló ($LASTEXITCODE)" }
  } finally {
    Pop-Location
    Remove-Item Env:CARGO_TARGET_DIR -ErrorAction SilentlyContinue
  }
  npx tauri build
  if ($LASTEXITCODE) { throw "tauri build falló ($LASTEXITCODE)" }
  # Instalador con interfaz propia: lleva dentro el instalador NSIS recién generado.
  # Comparte la carpeta target (dependencias ya compiladas y sin bloqueos del antivirus).
  $env:CARGO_TARGET_DIR = Join-Path $root 'src-tauri\target'
  Push-Location (Join-Path $root 'installer')
  try {
    cargo build --release --features custom-protocol
    if ($LASTEXITCODE) { throw "El instalador personalizado no compiló ($LASTEXITCODE)" }
  } finally {
    Pop-Location
    Remove-Item Env:CARGO_TARGET_DIR -ErrorAction SilentlyContinue
  }
  & (Join-Path $PSScriptRoot 'package-release.ps1')
} finally {
  Pop-Location
}

# Comprobación: los ejecutables no deben contener el nombre del usuario que compila.
foreach ($name in 'adminops.exe', 'adminops-setup.exe', 'adminops-barra.exe') {
  $exe = Join-Path $root "src-tauri\target\release\$name"
  $text = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($exe))
  $leaks = [regex]::Matches($text, [regex]::Escape($env:USERPROFILE)).Count
  if ($leaks) { throw "$name contiene $leaks rutas de $env:USERPROFILE" }
}
Write-Host "Comprobado: los ejecutables no contienen rutas del equipo de compilación."

# Prueba sobre el programa compilado (el portable recién empaquetado) y prueba de rapidez.
# Siempre: la prueba abre el .exe sin pedir administrador (no se queda en la ventana de UAC),
# así que no hace falta nadie delante. Si algo falla, la carpeta de la versión se renombra
# para que no se distribuya por error.
if ($env:ADMINOPS_SKIP_EXE_TEST) {
  Write-Warning "ADMINOPS_SKIP_EXE_TEST ya no salta nada: la prueba del .exe corre en cada build."
}
Push-Location $root
try {
  node tests/exe/exe.mjs
  $exeOk = -not $LASTEXITCODE
  # Q1: segunda pasada en modo tecnico (elevada por su tarea programada, sin UAC). Codigo 3: la tarea no esta
  # instalada (node tests/exe/exe.mjs --preparar-tecnico, una vez): se avisa y no para la build.
  node tests/exe/exe.mjs --tecnico
  if ($LASTEXITCODE -eq 3) {
    Write-Warning "Modo tecnico SIN PROBAR: falta la tarea (node tests/exe/exe.mjs --preparar-tecnico, un UAC una vez)."
  } elseif ($LASTEXITCODE) {
    $exeOk = $false
  }
  node tests/perf/budget.mjs
  $perfOk = -not $LASTEXITCODE
} finally {
  Pop-Location
}
if (-not ($exeOk -and $perfOk)) {
  $version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
  $dir = Join-Path $root "release\v$version"
  Rename-Item $dir "v$version-NO-DISTRIBUIR" -ErrorAction SilentlyContinue
  throw "La versión no pasó la prueba sobre el programa compilado o la de rapidez. Ver arriba."
}
