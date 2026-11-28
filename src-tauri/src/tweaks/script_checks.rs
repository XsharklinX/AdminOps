//! Pruebas sobre los scripts de PowerShell del catálogo (solo se compilan en tests):
//!
//! * Q3 · ningún arreglo sigue enlaces (junctions / symlinks) sobre carpetas que el usuario puede cambiar.
//! * Q2a · todos los scripts compilan según el analizador de PowerShell (un solo proceso, rápido).
//! * Q2b · los scripts que solo tocan carpetas del usuario se ejecutan sobre un perfil falso en %TEMP%,
//!   con una junction trampa: no deben fallar, deben devolver su frase y la trampa debe quedar intacta.

use super::catalog;
use super::model::Tweak;

// ───────────────────────── Q3 · enlaces ─────────────────────────

/// Un hallazgo: `(línea 1-based dentro del script, motivo)`.
type Finding = (usize, String);

/// Rutas que el usuario normal puede escribir (y por tanto llenar de enlaces) o derivadas de ellas.
fn touches_user_paths(lower_script: &str) -> bool {
    const MARKERS: &[&str] = &[
        "$userlocalappdata", "$userappdata", "$userprofile", "$usertemp",
        "$env:localappdata", "$env:appdata", "$env:userprofile", "$env:temp", "$env:tmp",
        "users\\", "$recycle.bin", "windows\\temp",
    ];
    // `Join-Path $env:SystemRoot 'Temp'` (C:\Windows\Temp lo escriben también los usuarios normales).
    MARKERS.iter().any(|m| lower_script.contains(m)) || lower_script.contains("systemroot 'temp'")
}

/// Texto de la línea sin su comentario (`# ...`). Aproximado: no entiende `#` dentro de cadenas.
fn without_comment(line: &str) -> &str {
    let bytes = line.as_bytes();
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'#' && (i == 0 || bytes[i - 1].is_ascii_whitespace()) {
            return &line[..i];
        }
    }
    line
}

fn tokens(stmt: &str) -> Vec<String> {
    stmt.split(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | '{' | '}' | ';' | '|' | ','))
        .filter(|t| !t.is_empty())
        .map(|t| t.to_ascii_lowercase())
        .collect()
}

/// `-Recurse` o cualquier abreviatura (`-r`, `-rec`…), también `-Recurse:$true`.
fn has_recurse(toks: &[String]) -> bool {
    toks.iter().any(|t| {
        let t = t.split(':').next().unwrap_or(t);
        t.len() >= 2 && t.starts_with('-') && "-recurse".starts_with(t)
    })
}

fn has_delete(toks: &[String]) -> bool {
    toks.iter().any(|t| matches!(t.as_str(), "remove-item" | "ri" | "rm" | "del" | "erase" | "rd" | "rmdir"))
}

fn has_list(toks: &[String]) -> bool {
    toks.iter().any(|t| matches!(t.as_str(), "get-childitem" | "gci" | "dir" | "ls"))
}

/// Analiza un script y devuelve los hallazgos sin excepción `# enlaces: <motivo>`.
pub fn link_findings(script: &str, user_paths: bool) -> Vec<Finding> {
    let lines: Vec<&str> = script.lines().collect();
    // Sentencias: una línea, o varias unidas cuando la anterior termina en `|` o en acento grave.
    let mut stmts: Vec<(usize, usize, String)> = Vec::new(); // (primera, última, texto)
    let mut i = 0;
    while i < lines.len() {
        let start = i;
        let mut text = without_comment(lines[i]).trim_end().to_string();
        while (text.ends_with('|') || text.ends_with('`')) && i + 1 < lines.len() {
            i += 1;
            text.push(' ');
            text.push_str(without_comment(lines[i]).trim());
        }
        stmts.push((start, i, text));
        i += 1;
    }
    let excused = |start: usize, end: usize| {
        let has = |l: &str| l.to_ascii_lowercase().split_once("# enlaces:").is_some_and(|(_, m)| !m.trim().is_empty());
        (start.saturating_sub(1)..=end).any(|n| lines.get(n).is_some_and(|l| has(l)))
    };
    let mut out: Vec<Finding> = Vec::new();
    let mut flag = |start: usize, end: usize, why: &str| {
        if !excused(start, end) {
            out.push((start + 1, why.to_string()));
        }
    };
    let any_delete = stmts.iter().any(|(_, _, s)| has_delete(&tokens(s)));
    for (idx, (start, end, text)) in stmts.iter().enumerate() {
        let toks = tokens(text);
        if toks.iter().any(|t| t == "icacls" || t == "icacls.exe") && toks.iter().any(|t| t == "/t") {
            flag(*start, *end, "icacls con /T (recorre siguiendo enlaces)");
        }
        if toks.iter().any(|t| t == "takeown" || t == "takeown.exe") && toks.iter().any(|t| t == "/r") {
            flag(*start, *end, "takeown con /R (recorre siguiendo enlaces)");
        }
        if !user_paths {
            continue;
        }
        let recurse = has_recurse(&toks);
        if has_delete(&toks) && recurse {
            flag(*start, *end, "Remove-Item con -Recurse sobre una ruta del usuario");
        } else if toks.iter().any(|t| matches!(t.as_str(), "rd" | "rmdir" | "del" | "erase")) && toks.iter().any(|t| t == "/s") {
            flag(*start, *end, "rd/del con /S sobre una ruta del usuario");
        } else if has_list(&toks) && recurse && has_delete(&toks) {
            flag(*start, *end, "Get-ChildItem -Recurse cuyo resultado se borra");
        } else if has_list(&toks) && recurse && any_delete {
            // `$x = Get-ChildItem -Recurse ...` y luego `$x | Remove-Item`.
            if let Some(var) = toks.first().filter(|t| t.starts_with('$')).filter(|_| toks.get(1).is_some_and(|t| t == "=")) {
                let used = stmts.iter().enumerate().any(|(j, (_, _, s))| j != idx && has_delete(&tokens(s)) && tokens(s).contains(var));
                if used {
                    flag(*start, *end, "Get-ChildItem -Recurse cuyo resultado se borra");
                }
            }
        }
    }
    out
}

/// Todos los hallazgos del catálogo, como `id (parte, línea N): motivo`.
fn catalog_link_findings(tweaks: &[Tweak]) -> Vec<String> {
    let mut all = Vec::new();
    for t in tweaks {
        let Some(sc) = &t.script else { continue };
        let parts = [("detect", &sc.detect), ("apply", &sc.apply), ("revert", &sc.revert), ("run", &sc.run)];
        let joined: String = parts.iter().filter_map(|(_, c)| c.as_deref()).collect::<Vec<_>>().join("\n").to_ascii_lowercase();
        let user_paths = touches_user_paths(&joined);
        for (part, code) in parts {
            let Some(code) = code else { continue };
            for (line, why) in link_findings(code, user_paths) {
                all.push(format!("{} ({part}, línea {line}): {why}. Bórralo sin seguir enlaces o, si la ruta solo la escriben administradores, añade `# enlaces: <motivo>`", t.id));
            }
        }
    }
    all
}

#[test]
fn no_script_follows_links() {
    let tweaks = catalog::load();
    let found = catalog_link_findings(&tweaks);
    assert!(found.is_empty(), "scripts que siguen enlaces:\n{}", found.join("\n"));
}

#[test]
fn link_detector_flags_and_excuses() {
    let f = |s: &str, user| link_findings(s, user).len();
    // Peligrosos
    assert_eq!(f("icacls $x /grant a:F /T", false), 1);
    assert_eq!(f("takeown /F $x /R /D S", false), 1);
    assert_eq!(f("Remove-Item $UserTemp\\x -Recurse -Force", true), 1);
    assert_eq!(f("Remove-Item $d -rec -Force", true), 1);
    assert_eq!(f("Get-ChildItem $p -Force |\n  Remove-Item -Recurse -Force", true), 1);
    assert_eq!(f("$x = Get-ChildItem $p -Recurse -File\n$x | Remove-Item -Force", true), 1);
    assert_eq!(f("cmd /c rd /s /q $p", true), 1);
    // Sin ruta de usuario, Remove-Item -Recurse no se marca (pero icacls /T sí, arriba).
    assert_eq!(f("Remove-Item $reg -Recurse", false), 0);
    // Medir sin borrar, o borrar sin recursión, es correcto.
    assert_eq!(f("(Get-ChildItem $p -Recurse -File | Measure-Object Length -Sum).Sum", true), 0);
    assert_eq!(f("Remove-Item -LiteralPath $f -Force", true), 0);
    assert_eq!(f("# Remove-Item $p -Recurse (comentario)", true), 0);
    // Excepciones: misma línea, línea anterior; sin motivo no vale.
    assert_eq!(f("Remove-Item $p -Recurse # enlaces: solo administradores", true), 0);
    assert_eq!(f("# enlaces: solo administradores\nRemove-Item $p -Recurse", true), 0);
    assert_eq!(f("# enlaces:\nRemove-Item $p -Recurse", true), 1);
    assert_eq!(f("# enlaces: motivo\n\nRemove-Item $p -Recurse", true), 1);
}

// ───────────────────────── Q2 · ejecución real de PowerShell ─────────────────────────

#[cfg(windows)]
mod ps {
    use super::catalog;
    use serde_json::{json, Value};
    use std::path::PathBuf;
    use std::time::Instant;

    /// Escribe `ps1` y `input` en una carpeta temporal, ejecuta `powershell.exe -File` (un solo proceso) y devuelve
    /// el JSON que el script deja en su segundo argumento. `fake_root` es una subcarpeta para perfiles falsos.
    fn run_ps_file(tag: &str, ps1: &str, build_input: impl FnOnce(&PathBuf) -> Value) -> Value {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("adminops-test-{tag}-{}-{nanos}", std::process::id()));
        let fake_root = dir.join("fake");
        std::fs::create_dir_all(&fake_root).unwrap();
        let script = dir.join("run.ps1");
        let (input, output) = (dir.join("in.json"), dir.join("out.json"));
        // BOM: Windows PowerShell 5.1 lee los .ps1 sin BOM en la página de códigos local.
        std::fs::write(&script, format!("\u{feff}{ps1}")).unwrap();
        std::fs::write(&input, build_input(&fake_root).to_string()).unwrap();
        let out = crate::ps::hidden("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&script)
            .arg(&input)
            .arg(&output)
            .output()
            .expect("no se pudo lanzar powershell.exe");
        let result = std::fs::read_to_string(&output);
        let stderr = String::from_utf8_lossy(&out.stderr).to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).to_string();
        // std no sigue junctions al borrar; el script ya las quitó de todas formas.
        let _ = std::fs::remove_dir_all(&dir);
        let text = result.unwrap_or_else(|e| panic!("el script de prueba no dejó resultado ({e}). stdout: {stdout} stderr: {stderr}"));
        serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap_or_else(|e| panic!("JSON inválido ({e}): {text}"))
    }

    const PARSE_PS1: &str = r##"param([string]$In, [string]$Out)
$ErrorActionPreference = 'Stop'
$items = [IO.File]::ReadAllText($In, [Text.Encoding]::UTF8) | ConvertFrom-Json
$res = @()
foreach ($it in $items) {
  $tokens = $null; $errs = $null
  [void][System.Management.Automation.Language.Parser]::ParseInput([string]$it.code, [ref]$tokens, [ref]$errs)
  if ($errs -and $errs.Count) {
    $msg = ($errs | ForEach-Object { "$($_.Extent.StartLineNumber): $($_.Message)" }) -join ' | '
    $res += [pscustomobject]@{ id = $it.id; error = $msg }
  } else {
    # `continue`/`break` sueltos (sin bucle ni switch propio, o dentro de ForEach-Object/scriptblock/función): en el modo
    # trabajo de pspool subirían al bucle del proceso y se saltarían el resto del trabajo.
    $ast = [System.Management.Automation.Language.Parser]::ParseInput([string]$it.code, [ref]$tokens, [ref]$errs)
    $loose = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.ContinueStatementAst] -or $n -is [System.Management.Automation.Language.BreakStatementAst] }, $true)
    $bad = @()
    foreach ($n in $loose) {
      $p = $n.Parent; $ok = $false
      while ($p) {
        if ($p -is [System.Management.Automation.Language.LoopStatementAst] -or $p -is [System.Management.Automation.Language.SwitchStatementAst]) { $ok = $true; break }
        if ($p -is [System.Management.Automation.Language.ScriptBlockExpressionAst] -or $p -is [System.Management.Automation.Language.FunctionDefinitionAst]) { break }
        $p = $p.Parent
      }
      if (-not $ok) { $bad += "$($n.Extent.StartLineNumber): '$($n.Extent.Text)' fuera de un bucle propio" }
    }
    if ($bad.Count) { $res += [pscustomobject]@{ id = $it.id; error = ($bad -join ' | ') } }
  }
}
[IO.File]::WriteAllText($Out, (ConvertTo-Json -InputObject @($res) -Depth 4 -Compress), (New-Object Text.UTF8Encoding($false)))
"##;

    /// Q2a · todos los scripts del catálogo compilan (un solo proceso de PowerShell).
    #[test]
    fn all_scripts_parse() {
        let started = Instant::now();
        let mut items = vec![
            json!({ "id": "__canario__", "code": "if ($x -eq 1 { 'a' }" }),
            json!({ "id": "__canario_continue__", "code": "1..3 | ForEach-Object { if ($_ -eq 2) { continue } $_ }" }),
            json!({ "id": "__bucle_propio__", "code": "foreach ($i in 1..3) { if ($i -eq 2) { continue } $i }; switch (1) { 1 { break } }" }),
        ];
        let mut checked = 0;
        for t in catalog::load() {
            let Some(sc) = &t.script else { continue };
            for (part, code) in [("detect", &sc.detect), ("apply", &sc.apply), ("revert", &sc.revert), ("run", &sc.run)] {
                if let Some(code) = code {
                    items.push(json!({ "id": format!("{} ({part})", t.id), "code": code }));
                    checked += 1;
                }
            }
        }
        let res = run_ps_file("parse", PARSE_PS1, |_| Value::Array(items));
        let errors: Vec<(String, String)> = res
            .as_array()
            .unwrap()
            .iter()
            .map(|e| (e["id"].as_str().unwrap_or("?").to_string(), e["error"].as_str().unwrap_or("").to_string()))
            .collect();
        // La comprobación de verdad detecta errores.
        assert!(errors.iter().any(|(id, _)| id == "__canario__"), "el analizador no detectó el script roto de control");
        assert!(errors.iter().any(|(id, _)| id == "__canario_continue__"), "no se detectó el `continue` suelto de control");
        assert!(!errors.iter().any(|(id, _)| id == "__bucle_propio__"), "un `continue` dentro de su bucle no es un fallo");
        let real: Vec<String> = errors.iter().filter(|(id, _)| !id.starts_with("__")).map(|(id, e)| format!("{id}: {e}")).collect();
        assert!(real.is_empty(), "scripts que no compilan:\n{}", real.join("\n"));
        assert!(checked >= 25, "solo {checked} scripts");
        eprintln!("{checked} scripts analizados en {:?}", started.elapsed());
    }

    const FAKE_PS1: &str = r##"param([string]$In, [string]$Out)
$ErrorActionPreference = 'Stop'
$rnSpec = [IO.File]::ReadAllText($In, [Text.Encoding]::UTF8) | ConvertFrom-Json
# Nada de tocar el Explorador ni procesos reales: se sustituyen por funciones vacias.
function Stop-Process { }
function Start-Process { }
function Get-Process { if ($args -contains 'explorer') { 1 } }
$rnRes = @()
foreach ($rnS in $rnSpec.scripts) {
  $rnBase = Join-Path $rnSpec.root $rnS.id
  $rnTrap = Join-Path $rnBase 'trap'
  $rnProf = Join-Path $rnBase 'profile'
  $rnTrapFiles = 'secret.txt', 'sub\deep.txt', 'Cache\victim.txt', 'cache2\victim2.txt', 'GPUCache\victim3.txt'
  foreach ($rnF in $rnTrapFiles) {
    $rnP = Join-Path $rnTrap $rnF
    New-Item -ItemType Directory -Force -Path (Split-Path $rnP) | Out-Null
    [IO.File]::WriteAllText($rnP, 'intacto')
  }
  $UserSid = ''
  $UserHive = 'HKCU:'
  $UserProfile = $rnProf
  $UserAppData = Join-Path $rnProf 'AppData\Roaming'
  $UserLocalAppData = Join-Path $rnProf 'AppData\Local'
  $UserTemp = Join-Path $UserLocalAppData 'Temp'
  foreach ($rnD in $UserAppData, $UserLocalAppData, $UserTemp) { New-Item -ItemType Directory -Force -Path $rnD | Out-Null }
  foreach ($rnF in $rnS.files) {
    $rnP = Join-Path $rnProf $rnF
    New-Item -ItemType Directory -Force -Path (Split-Path $rnP) | Out-Null
    [IO.File]::WriteAllText($rnP, 'x')
  }
  foreach ($rnJ in $rnS.junctions) {
    $rnP = Join-Path $rnProf $rnJ
    New-Item -ItemType Directory -Force -Path (Split-Path $rnP) | Out-Null
    New-Item -ItemType Junction -Path $rnP -Value $rnTrap | Out-Null
  }
  $rnErr = $null; $rnLast = $null
  try {
    $rnOut = @(& ([ScriptBlock]::Create([string]$rnS.code)) | ForEach-Object { "$_" })
    $rnLast = ($rnOut | Where-Object { $_.Trim() } | Select-Object -Last 1)
  } catch { $rnErr = $_.Exception.Message }
  $rnTrapOk = $true
  foreach ($rnF in $rnTrapFiles) {
    $rnP = Join-Path $rnTrap $rnF
    if (-not (Test-Path -LiteralPath $rnP) -or ([IO.File]::ReadAllText($rnP) -ne 'intacto')) { $rnTrapOk = $false }
  }
  $rnLeft = @(foreach ($rnF in $rnS.gone) { if (Test-Path -LiteralPath (Join-Path $rnProf $rnF)) { $rnF } })
  $rnMiss = @(foreach ($rnF in $rnS.keep) { if (-not (Test-Path -LiteralPath (Join-Path $rnProf $rnF))) { $rnF } })
  foreach ($rnJ in $rnS.junctions) {
    $rnItem = Get-Item -LiteralPath (Join-Path $rnProf $rnJ) -Force -ErrorAction SilentlyContinue
    if ($rnItem -and ($rnItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { try { [IO.Directory]::Delete($rnItem.FullName) } catch {} }
  }
  $rnRes += [pscustomobject]@{ id = $rnS.id; error = $rnErr; last = $rnLast; trapOk = $rnTrapOk; leftover = $rnLeft; missing = $rnMiss }
}
[IO.File]::WriteAllText($Out, (ConvertTo-Json -InputObject @($rnRes) -Depth 5 -Compress), (New-Object Text.UTF8Encoding($false)))
"##;

    struct Case {
        id: &'static str,
        files: &'static [&'static str],
        junctions: &'static [&'static str],
        gone: &'static [&'static str],
        keep: &'static [&'static str],
        /// Trozos que debe contener su última línea de salida.
        phrase: &'static [&'static str],
    }

    const RDP: &str = r"AppData\Local\Microsoft\Terminal Server Client\Cache";
    const EXPLORER: &str = r"AppData\Local\Microsoft\Windows\Explorer";
    const TEMP: &str = r"AppData\Local\Temp";
    const CHROME: &str = r"AppData\Local\Google\Chrome\User Data";
    const EDGE: &str = r"AppData\Local\Microsoft\Edge\User Data";
    const FF: &str = r"AppData\Local\Mozilla\Firefox\Profiles";

    fn cases() -> Vec<Case> {
        // Los textos de ruta se arman con format!, así que se filtran a 'static con Box::leak (solo en tests).
        let s = |t: String| -> &'static str { Box::leak(t.into_boxed_str()) };
        let l = |v: Vec<String>| -> &'static [&'static str] { Box::leak(v.into_iter().map(s).collect::<Vec<_>>().into_boxed_slice()) };
        vec![
            Case {
                id: "repair.rdp-cache",
                files: l(vec![format!(r"{RDP}\bcache24.bmc"), format!(r"{RDP}\Cache0001.bin"), format!(r"{RDP}\notas.txt")]),
                junctions: l(vec![format!(r"{RDP}\bcache99.bmc")]),
                gone: l(vec![format!(r"{RDP}\bcache24.bmc"), format!(r"{RDP}\Cache0001.bin")]),
                keep: l(vec![format!(r"{RDP}\notas.txt")]),
                phrase: &["vaciada"],
            },
            Case {
                id: "repair.icon-cache",
                files: l(vec![
                    r"AppData\Local\IconCache.db".into(),
                    format!(r"{EXPLORER}\iconcache_32.db"),
                    format!(r"{EXPLORER}\thumbcache_256.db"),
                    format!(r"{EXPLORER}\otro.txt"),
                ]),
                junctions: l(vec![format!(r"{EXPLORER}\iconcache_enlace"), format!(r"{EXPLORER}\thumbcache_enlace")]),
                gone: l(vec![r"AppData\Local\IconCache.db".into(), format!(r"{EXPLORER}\iconcache_32.db"), format!(r"{EXPLORER}\thumbcache_256.db")]),
                keep: l(vec![format!(r"{EXPLORER}\otro.txt")]),
                phrase: &["reconstruida"],
            },
            Case {
                id: "cleanup.user-temp",
                files: l(vec![format!(r"{TEMP}\a.tmp"), format!(r"{TEMP}\sub\b.tmp"), format!(r"{TEMP}\sub\hondo\c.tmp")]),
                junctions: l(vec![format!(r"{TEMP}\enlace"), format!(r"{TEMP}\sub\enlace2")]),
                gone: l(vec![
                    format!(r"{TEMP}\a.tmp"),
                    format!(r"{TEMP}\sub"),
                    format!(r"{TEMP}\enlace"),
                ]),
                keep: &[],
                phrase: &["Liberados"],
            },
            Case {
                id: "cleanup.teams-cache",
                files: l(vec![
                    r"AppData\Roaming\Microsoft\Teams\Cache\c1".into(),
                    r"AppData\Roaming\Microsoft\Teams\IndexedDB\i1".into(),
                    r"AppData\Roaming\Microsoft\Teams\settings.json".into(),
                    r"AppData\Local\Packages\MSTeams_8wekyb3d8bbwe\LocalCache\x\y.bin".into(),
                ]),
                junctions: l(vec![
                    r"AppData\Roaming\Microsoft\Teams\blob_storage".into(),
                    r"AppData\Local\Packages\MSTeams_8wekyb3d8bbwe\LocalCache\enlace".into(),
                ]),
                gone: l(vec![
                    r"AppData\Roaming\Microsoft\Teams\Cache".into(),
                    r"AppData\Roaming\Microsoft\Teams\IndexedDB".into(),
                    r"AppData\Roaming\Microsoft\Teams\blob_storage".into(),
                    r"AppData\Local\Packages\MSTeams_8wekyb3d8bbwe\LocalCache".into(),
                ]),
                keep: l(vec![r"AppData\Roaming\Microsoft\Teams\settings.json".into()]),
                phrase: &["Liberados", "Teams"],
            },
            Case {
                id: "cleanup.browser-cache",
                files: l(vec![
                    format!(r"{CHROME}\Default\Cache\f1"),
                    format!(r"{CHROME}\Default\Code Cache\js\f2"),
                    format!(r"{CHROME}\Default\Cookies"),
                    format!(r"{CHROME}\Profile 1\GPUCache\f3"),
                    format!(r"{EDGE}\Default\Cache\Cache_Data\e1"),
                    format!(r"{FF}\x.default\cache2\entries\ff1"),
                    format!(r"{FF}\x.default\prefs.js"),
                ]),
                junctions: l(vec![
                    format!(r"{CHROME}\Default\Service Worker\CacheStorage"),
                    format!(r"{CHROME}\Profile 2"),
                    format!(r"{EDGE}\Default\Cache\Cache_Data\enlace"),
                    format!(r"{FF}\perfil-trampa"),
                ]),
                gone: l(vec![
                    format!(r"{CHROME}\Default\Cache"),
                    format!(r"{CHROME}\Default\Code Cache"),
                    format!(r"{CHROME}\Profile 1\GPUCache"),
                    format!(r"{CHROME}\Default\Service Worker\CacheStorage"),
                    format!(r"{EDGE}\Default\Cache"),
                    format!(r"{FF}\x.default\cache2"),
                ]),
                keep: l(vec![format!(r"{CHROME}\Default\Cookies"), format!(r"{FF}\x.default\prefs.js")]),
                phrase: &["Liberados", "Chrome", "Edge", "Firefox"],
            },
        ]
    }

    /// Q2b · scripts que solo tocan carpetas del usuario, sobre un perfil falso con una junction trampa.
    #[test]
    fn user_folder_scripts_run_on_fake_profile_without_following_links() {
        let tweaks = catalog::load();
        let cases = cases();
        // Guardia: estos scripts no deben tocar registro, servicios ni el sistema.
        const FORBIDDEN: &[&str] = &[
            "hklm", "hkcu", "registry::", "set-itemproperty", "new-itemproperty", "remove-itemproperty", "stop-service",
            "start-service", "restart-service", "set-service", "sc.exe", "netsh", "dism", "reg.exe", "schtasks", "invoke-expression",
        ];
        let mut scripts = Vec::new();
        for c in &cases {
            let t = tweaks.iter().find(|t| t.id == c.id).unwrap_or_else(|| panic!("{}: no está en el catálogo", c.id));
            let code = t.script.as_ref().and_then(|s| s.run.clone()).unwrap_or_else(|| panic!("{}: sin script.run", c.id));
            let lower = code.to_ascii_lowercase();
            for bad in FORBIDDEN {
                assert!(!lower.contains(bad), "{}: usa «{bad}»; no se puede ejecutar en la prueba con carpeta falsa", c.id);
            }
            assert!(!t.needs_admin(), "{}: pide administrador; no se ejecuta en pruebas", c.id);
            scripts.push(json!({ "id": c.id, "code": code, "files": c.files, "junctions": c.junctions, "gone": c.gone, "keep": c.keep }));
        }
        let res = run_ps_file("fake", FAKE_PS1, |root| json!({ "root": root.to_string_lossy(), "scripts": scripts }));
        let res = res.as_array().expect("resultado no es una lista");
        assert_eq!(res.len(), cases.len(), "faltan resultados: {res:?}");
        let mut problems = Vec::new();
        for (c, r) in cases.iter().zip(res) {
            let id = c.id;
            if let Some(e) = r["error"].as_str() {
                problems.push(format!("{id}: falló: {e}"));
            }
            let last = r["last"].as_str().unwrap_or("");
            for p in c.phrase {
                if !last.contains(p) {
                    problems.push(format!("{id}: su frase «{last}» no contiene «{p}»"));
                }
            }
            if r["trapOk"] != json!(true) {
                problems.push(format!("{id}: LA CARPETA TRAMPA SE TOCÓ: el script siguió una junction"));
            }
            for k in ["leftover", "missing"] {
                let v: Vec<&str> = r[k].as_array().map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
                if !v.is_empty() {
                    let what = if k == "leftover" { "debía borrarse y sigue" } else { "debía conservarse y falta" };
                    problems.push(format!("{id}: {what}: {v:?}"));
                }
            }
        }
        assert!(problems.is_empty(), "{}", problems.join("\n"));
    }
}
