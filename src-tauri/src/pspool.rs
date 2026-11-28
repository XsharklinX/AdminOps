//! Procesos de PowerShell reutilizables para consultas.
//!
//! Arrancar powershell.exe cuesta ~300 ms; una consulta típica (detectar un
//! ajuste, leer una lista) tarda mucho menos. Aquí se mantienen hasta
//! `MAX_HOSTS` procesos vivos que reciben scripts por stdin y devuelven el
//! resultado por stdout con un protocolo de una línea.
//!
//! Las consultas sin tarea asociada usan estos procesos compartidos. Cada script
//! corre en su propio ámbito (`& { }`), así que sus variables no se filtran a la
//! siguiente consulta.
//!
//! «Modo trabajo» (más abajo): los scripts del catálogo con tarea (aplicar,
//! deshacer, ejecutar) van a otros procesos, propios, un trabajo a la vez, con
//! el mismo resultado que un PowerShell de un solo uso (salida, errores y
//! código, también `exit N`). Cancelar o pasarse del tiempo termina ese
//! proceso, igual que antes; el siguiente trabajo arranca otro.

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Condvar, LazyLock, Mutex};
use std::time::{Duration, Instant};

/// 5 procesos: el diagnóstico lanza ~10 consultas a la vez (medido: 15 % más rápido que con 3).
/// Los que sobran de `KEEP_IDLE` se cierran tras `IDLE_TTL` sin uso, así que en reposo no gasta más.
const MAX_HOSTS: usize = 5;
const KEEP_IDLE: usize = 2;
const IDLE_TTL: Duration = Duration::from_secs(180);

/// Tamaño del pool (se puede forzar con ADMINOPS_PS_HOSTS para medir).
///
/// Cada proceso de PowerShell ronda los 60-100 MB. En el portátil del técnico
/// cinco a la vez hacen el diagnóstico más rápido; en el equipo de un cliente
/// con 4 GB son medio giga dedicado a esperar, y encima con menos núcleos no
/// hay dónde ejecutarlos en paralelo. Ahí se baja a dos.
fn max_hosts() -> usize {
    if let Some(n) = std::env::var("ADMINOPS_PS_HOSTS").ok().and_then(|v| v.parse().ok()).filter(|n| (1..=8).contains(n)) {
        return n;
    }
    if modest_machine() { 2 } else { MAX_HOSTS }
}

/// ¿Equipo justo de recursos? Mismo criterio que la interfaz (src/lib/machine.ts):
/// 4 GB de RAM o menos, o 4 núcleos o menos.
pub fn modest_machine() -> bool {
    static MODEST: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *MODEST.get_or_init(|| {
        let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
        let mut sys = sysinfo::System::new();
        sys.refresh_memory();
        let gb = sys.total_memory() / 1_073_741_824;
        let modest = gb <= 4 || cores <= 4;
        log::info!("Equipo: {cores} núcleos · {gb} GB{}", if modest { " · justo de recursos" } else { "" });
        modest
    })
}
const MARKER: &str = "\u{1e}ADMINOPS ";

/// Bucle del proceso anfitrión. Cada script llega como una línea con su número de
/// líneas y luego las líneas (UTF-8); la respuesta es `MARKER OK|ERR <n>` y n
/// líneas. Sin base64 ni `-EncodedCommand`: los antivirus de empresa lo tratan
/// como señal de malware.
const HOST_SCRIPT: &str = r#"
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ProgressPreference = 'SilentlyContinue'
$marker = [string][char]0x1e + 'ADMINOPS '
while ($true) {
  $header = [Console]::In.ReadLine()
  if ($null -eq $header) { break }
  $count = [int]$header
  $lines = New-Object 'System.Collections.Generic.List[string]'
  for ($i = 0; $i -lt $count; $i++) { $lines.Add([Console]::In.ReadLine()) }
  $ok = $true
  try {
    $sb = [ScriptBlock]::Create($lines -join [char]10)
    $out = @(& { $ErrorActionPreference = 'Stop'; & $sb }) | ForEach-Object {
      if ($_ -is [string]) { $_ } else { ($_ | Out-String -Width 4096).TrimEnd() }
    }
    $text = $out -join [char]10
  } catch {
    $ok = $false
    $text = $_.Exception.Message
  }
  $outLines = ([string]$text) -split [char]10
  $status = if ($ok) { 'OK ' } else { 'ERR ' }
  [Console]::Out.WriteLine($marker + $status + $outLines.Count)
  foreach ($l in $outLines) { [Console]::Out.WriteLine($l) }
  [Console]::Out.Flush()
}
"#;

struct Host {
    child: Child,
    stdin: ChildStdin,
    lines: Receiver<String>,
}

/// Mete el proceso en un "job" que Windows cierra al terminar AdminOps (por la
/// razón que sea, también si se mata): ningún PowerShell del pool queda vivo
/// reteniendo archivos (p. ej. las DLL de sensores durante una actualización).
#[cfg(windows)]
fn kill_with_app(child: &std::process::Child) {
    use std::os::windows::io::AsRawHandle;
    use std::sync::OnceLock;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    // El handle del job vive lo que vive AdminOps (nunca se cierra a mano).
    static JOB: OnceLock<usize> = OnceLock::new();
    let job = *JOB.get_or_init(|| unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return 0;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        job as usize
    });
    if job != 0 {
        unsafe { AssignProcessToJobObject(job as _, child.as_raw_handle() as _) };
    }
}

#[cfg(not(windows))]
fn kill_with_app(_: &std::process::Child) {}

impl Host {
    fn spawn() -> Result<Host, String> {
        let mut child = crate::ps::hidden("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", HOST_SCRIPT])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            // stderr no se lee: si se dejara en pipe podría llenarse y bloquear el proceso.
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("No se pudo iniciar PowerShell: {e}"))?;
        kill_with_app(&child);
        let stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        log::debug!("PowerShell persistente iniciado (pid {})", child.id());
        Ok(Host { child, stdin, lines: rx })
    }

    /// Ejecuta un script. `Err(None)` = el proceso quedó inservible.
    fn run(&mut self, script: &str, timeout: Option<Duration>) -> Result<Result<String, String>, String> {
        let lines: Vec<&str> = script.split('\n').map(|l| l.trim_end_matches('\r')).collect();
        let mut payload = format!("{}\n", lines.len());
        for l in &lines {
            payload.push_str(l);
            payload.push('\n');
        }
        self.stdin.write_all(payload.as_bytes()).and_then(|_| self.stdin.flush()).map_err(|e| e.to_string())?;
        let deadline = timeout.map(|t| Instant::now() + t);
        let wait = || deadline.map_or(Duration::from_secs(3600), |d| d.saturating_duration_since(Instant::now()));
        let next = |rx: &Receiver<String>| match rx.recv_timeout(wait()) {
            Ok(line) => Ok(line),
            Err(RecvTimeoutError::Timeout) => Err("timeout".to_string()),
            Err(RecvTimeoutError::Disconnected) => Err("el proceso terminó".to_string()),
        };
        loop {
            // Líneas sueltas (p. ej. Write-Host) se ignoran: solo cuenta el marcador.
            let line = next(&self.lines)?;
            let Some(rest) = line.strip_prefix(MARKER) else { continue };
            let (status, n) = rest.split_once(' ').unwrap_or((rest, "0"));
            let n: usize = n.trim().parse().unwrap_or(0);
            let mut body = Vec::with_capacity(n);
            for _ in 0..n {
                body.push(next(&self.lines)?.trim_end_matches('\r').to_string());
            }
            let text = body.join("\n").trim().to_string();
            return Ok(if status.trim() == "OK" { Ok(text) } else { Err(text) });
        }
    }

    fn kill(mut self) {
        let _ = crate::ps::hidden("taskkill.exe")
            .args(["/T", "/F", "/PID", &self.child.id().to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        let _ = self.child.wait();
    }
}

struct Pool {
    /// Procesos libres y desde cuándo.
    idle: Vec<(Host, Instant)>,
    live: usize,
}

static POOL: LazyLock<(Mutex<Pool>, Condvar)> =
    LazyLock::new(|| (Mutex::new(Pool { idle: Vec::new(), live: 0 }), Condvar::new()));

fn acquire() -> Result<Host, String> {
    let (lock, cv) = &*POOL;
    let mut pool = lock.lock().unwrap_or_else(|e| e.into_inner());
    loop {
        if let Some((h, _)) = pool.idle.pop() {
            return Ok(h);
        }
        if pool.live < max_hosts() {
            pool.live += 1;
            drop(pool);
            return Host::spawn().inspect_err(|_| {
                lock.lock().unwrap_or_else(|e| e.into_inner()).live -= 1;
                cv.notify_one();
            });
        }
        pool = cv.wait(pool).unwrap_or_else(|e| e.into_inner());
    }
}

fn release(host: Option<Host>) {
    let (lock, cv) = &*POOL;
    let mut pool = lock.lock().unwrap_or_else(|e| e.into_inner());
    match host {
        Some(h) => pool.idle.push((h, Instant::now())),
        None => pool.live -= 1,
    }
    cv.notify_one();
}

/// Cierra los procesos que llevan tiempo sin usarse (dejando `KEEP_IDLE`).
fn reap() {
    let (lock, _) = &*POOL;
    let expired: Vec<Host> = {
        let mut pool = lock.lock().unwrap_or_else(|e| e.into_inner());
        // Los más recientes quedan al final (pop los reutiliza primero).
        let keep_from = pool.idle.len().saturating_sub(KEEP_IDLE);
        let mut out = Vec::new();
        let mut i = 0;
        while i < keep_from.min(pool.idle.len()) {
            if pool.idle[i].1.elapsed() >= IDLE_TTL {
                out.push(pool.idle.remove(i).0);
                pool.live -= 1;
            } else {
                i += 1;
            }
        }
        out
    };
    for h in expired {
        h.kill();
    }
}

/// Ejecuta un script de consulta en un proceso persistente.
pub fn query(script: &str, timeout: Option<Duration>, detail: &str) -> Result<String, String> {
    let start = Instant::now();
    let mut host = acquire()?;
    match host.run(script, timeout) {
        Ok(result) => {
            release(Some(host));
            let ms = start.elapsed().as_millis();
            match &result {
                Ok(_) => log::debug!("PowerShell (pool) ok en {ms} ms: {detail}"),
                Err(e) => log::warn!("PowerShell (pool) falló en {ms} ms: {detail} → {e}"),
            }
            result.map_err(|e| crate::ps::clean_error(&e))
        }
        Err(why) => {
            host.kill();
            release(None);
            if why == "timeout" {
                let secs = timeout.map_or(0, |t| t.as_secs());
                log::error!("PowerShell (pool) superó {secs} s y se detuvo: {detail}");
                Err(format!("PowerShell tardó más de {secs} s y se detuvo."))
            } else {
                log::warn!("PowerShell (pool) se perdió ({why}): {detail}");
                Err(format!("PowerShell se cerró inesperadamente ({why}). Si se repite, puede que el antivirus lo esté bloqueando: pide a TI que añada AdminOps a sus exclusiones."))
            }
        }
    }
}

/// Arranca un proceso en segundo plano para que la primera consulta no espere.
pub fn warm_up() {
    std::thread::spawn(|| {
        // WebView2 primero: la consola se prepara cuando la interfaz ya está pintada
        // (o a los 20 s, si tarda), y aun así queda lista antes del primer clic.
        crate::window_state::wait_until_ready(Duration::from_secs(20));
        std::thread::sleep(Duration::from_secs(1));
        let _ = query("1", Some(Duration::from_secs(30)), "calentamiento");
        loop {
            std::thread::sleep(Duration::from_secs(60));
            reap();
        }
    });
}

// ---------- Modo trabajo ----------

/// Sin uso durante este tiempo, el proceso de trabajos se cierra solo.
const JOB_IDLE_TTL: Duration = Duration::from_secs(60);
/// Lo que espera a que el proceso nuevo diga que está listo.
const JOB_READY_TIMEOUT: Duration = Duration::from_secs(20);

/// Bucle del proceso de trabajos. Cada trabajo llega como en las consultas (número
/// de líneas y las líneas, UTF-8, sin base64) y corre al nivel superior, igual que
/// en un PowerShell de un solo uso: misma salida por la consola (formato, Write-Host,
/// avisos), mismo stderr (errores y lo que escriban los programas que lance) y mismo
/// código (0, 1 si lanza un error). Al final: stderr `MARKER` y stdout
/// `MARKER <código>` (con ` retire` si el trabajo cambió la codificación de la consola).
/// `exit N` cierra este proceso con el código N, como cerraba el suyo: AdminOps lo
/// devuelve y el siguiente trabajo arranca otro proceso (en una canalización anidada
/// `exit` no cerraría nada, pero ahí lo que un programa escribe por stderr pasa a ser
/// un error que corta el script, y eso cambiaría lo que hace el catálogo).
/// Las variables del bucle son privadas (el trabajo no las ve) y después de cada
/// trabajo se deja todo como estaba: variables y funciones globales, `$Error`,
/// `$LASTEXITCODE`, carpeta actual y variables de entorno.
const JOB_HOST_SCRIPT: &str = r#"
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
& {
  New-Variable -Name aoN -Option Private
  foreach ($aoN in 'aoKeepVars', 'aoKeepFns', 'aoMarker', 'aoEnv', 'aoDir', 'aoLoc', 'aoHeader', 'aoCount', 'aoLines', 'aoI', 'aoText', 'aoExit', 'aoNow', 'aoK', 'aoV', 'aoRetire') {
    New-Variable -Name $aoN -Option Private
  }
  $aoKeepVars = @{}
  $aoKeepFns = @{}
  foreach ($aoV in @(Get-Variable -Scope Global)) { $aoKeepVars[$aoV.Name] = $true }
  foreach ($aoV in @(Get-ChildItem function:)) { $aoKeepFns[$aoV.Name] = $true }
  $aoMarker = [string][char]0x1e + 'ADMINOPS '
  $aoEnv = [Environment]::GetEnvironmentVariables('Process')
  $aoDir = [Environment]::CurrentDirectory
  $aoLoc = (Get-Location).Path
  [Console]::Out.Write($aoMarker + "READY`n")
  [Console]::Out.Flush()
  while ($true) {
    $aoHeader = [Console]::In.ReadLine()
    if ($null -eq $aoHeader) { break }
    $aoCount = [int]$aoHeader
    $aoLines = New-Object 'System.Collections.Generic.List[string]'
    for ($aoI = 0; $aoI -lt $aoCount; $aoI++) { $aoLines.Add([Console]::In.ReadLine()) }
    $aoText = $aoLines -join [char]10
    Remove-Variable -Name LASTEXITCODE -Scope Global -Force -ErrorAction SilentlyContinue
    $global:Error.Clear()
    $aoExit = 0
    try {
      & ([ScriptBlock]::Create($aoText)) | Out-Default
    } catch {
      $aoExit = 1
      [Console]::Out.Flush()
      [Console]::Error.Write(($_ | Out-String))
    }
    [Console]::Out.Flush()
    foreach ($aoV in @(Get-Variable -Scope Global)) {
      if (-not $aoKeepVars.ContainsKey($aoV.Name)) { Remove-Variable -Name $aoV.Name -Scope Global -Force -ErrorAction SilentlyContinue }
    }
    foreach ($aoV in @(Get-ChildItem function:)) {
      if (-not $aoKeepFns.ContainsKey($aoV.Name)) { Remove-Item -LiteralPath ('function:' + $aoV.Name) -Force -ErrorAction SilentlyContinue }
    }
    Set-Location -LiteralPath $aoLoc
    [Environment]::CurrentDirectory = $aoDir
    $aoNow = [Environment]::GetEnvironmentVariables('Process')
    foreach ($aoK in @($aoNow.Keys)) { if (-not $aoEnv.Contains($aoK)) { [Environment]::SetEnvironmentVariable($aoK, $null, 'Process') } }
    foreach ($aoK in @($aoEnv.Keys)) { if ($aoNow[$aoK] -cne $aoEnv[$aoK]) { [Environment]::SetEnvironmentVariable($aoK, $aoEnv[$aoK], 'Process') } }
    $aoRetire = ([Console]::OutputEncoding.CodePage -ne 65001) -or ([Console]::InputEncoding.CodePage -ne 65001)
    [Console]::Error.Write($aoMarker + "`n")
    [Console]::Error.Flush()
    if ($aoRetire) { [Console]::Out.Write($aoMarker + $aoExit + " retire`n") } else { [Console]::Out.Write($aoMarker + $aoExit + "`n") }
    [Console]::Out.Flush()
  }
}
"#;

/// Lo que llega de un proceso de trabajos.
enum Ev {
    Ready,
    Out(Vec<u8>),
    /// Fin del trabajo con su código; `true` = no reutilizar el proceso.
    Done(i32, bool),
    OutEnd,
    Err(Vec<u8>),
    ErrDone,
    ErrEnd,
}

/// Lee líneas crudas (bytes exactos) y separa el marcador del final de cada trabajo.
fn pump(pipe: impl std::io::Read, tx: mpsc::Sender<Ev>, is_err: bool) {
    let marker = MARKER.as_bytes();
    let mut reader = BufReader::new(pipe);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        let at = buf.windows(marker.len()).position(|w| w == marker);
        let evs = match at {
            None => vec![if is_err { Ev::Err(buf.clone()) } else { Ev::Out(buf.clone()) }],
            Some(p) => {
                let mut evs = Vec::new();
                if p > 0 {
                    evs.push(if is_err { Ev::Err(buf[..p].to_vec()) } else { Ev::Out(buf[..p].to_vec()) });
                }
                let rest = String::from_utf8_lossy(&buf[p + marker.len()..]).trim().to_string();
                evs.push(match (is_err, rest.as_str()) {
                    (true, _) => Ev::ErrDone,
                    (false, "READY") => Ev::Ready,
                    (false, n) => {
                        let mut parts = n.split_whitespace();
                        let code = parts.next().and_then(|c| c.parse().ok()).unwrap_or(1);
                        Ev::Done(code, parts.next() == Some("retire"))
                    }
                });
                evs
            }
        };
        for ev in evs {
            if tx.send(ev).is_err() {
                return;
            }
        }
    }
    let _ = tx.send(if is_err { Ev::ErrEnd } else { Ev::OutEnd });
}

struct JobHost {
    child: Child,
    stdin: Option<ChildStdin>,
    events: Receiver<Ev>,
}

/// Cómo acabó un trabajo en su proceso.
enum JobEnd {
    /// Terminó y el proceso sigue sirviendo.
    Done { code: i32, out: Vec<u8>, err: Vec<u8>, reusable: bool },
    /// El proceso se cerró con el trabajo (`exit N`, cancelado, `[Environment]::Exit`, antivirus…).
    Died { status: Option<(bool, Option<i32>)>, out: Vec<u8>, err: Vec<u8> },
    TimedOut { out: Vec<u8>, err: Vec<u8> },
    /// No se llegó a enviar: el trabajo no corrió.
    NotSent,
}

impl JobHost {
    fn spawn() -> Result<JobHost, String> {
        let mut child = crate::ps::hidden("powershell.exe")
            .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", JOB_HOST_SCRIPT])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("No se pudo iniciar PowerShell: {e}"))?;
        // Sin «job» de Windows (al revés que las consultas): lo que arranque un trabajo
        // (p. ej. explorer.exe) no debe cerrarse con AdminOps. Si AdminOps termina, la
        // entrada se cierra y el bucle acaba solo.
        let stdin = child.stdin.take();
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();
        let (tx, rx) = mpsc::channel();
        let tx_err = tx.clone();
        std::thread::spawn(move || pump(stdout, tx, false));
        std::thread::spawn(move || pump(stderr, tx_err, true));
        let host = JobHost { child, stdin, events: rx };
        let deadline = Instant::now() + JOB_READY_TIMEOUT;
        loop {
            match host.events.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(Ev::Ready) => break,
                Ok(Ev::OutEnd) | Err(_) => {
                    host.kill();
                    return Err("el proceso de trabajos no arrancó".into());
                }
                Ok(_) => {}
            }
        }
        log::debug!("PowerShell de trabajos iniciado (pid {})", host.child.id());
        Ok(host)
    }

    fn pid(&self) -> u32 {
        self.child.id()
    }

    fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// Ejecuta un trabajo (`script` ya lleva el preámbulo de `ps::job_script`).
    fn run(&mut self, script: &str, timeout: Option<Duration>) -> JobEnd {
        let lines: Vec<&str> = script.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
        let mut payload = format!("{}\n", lines.len());
        for l in &lines {
            payload.push_str(l);
            payload.push('\n');
        }
        // Lo que quedara de un trabajo anterior no es de este.
        while self.events.try_recv().is_ok() {}
        let Some(stdin) = self.stdin.as_mut() else { return JobEnd::NotSent };
        if stdin.write_all(payload.as_bytes()).and_then(|_| stdin.flush()).is_err() {
            return JobEnd::NotSent;
        }
        let start = Instant::now();
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let (mut done, mut done_at): (Option<(i32, bool)>, Option<Instant>) = (None, None);
        let (mut err_done, mut out_end, mut err_end) = (false, false, false);
        let mut died_at: Option<Instant> = None;
        loop {
            match self.events.recv_timeout(Duration::from_millis(50)) {
                Ok(Ev::Out(b)) => out.extend(b),
                Ok(Ev::Err(b)) => err.extend(b),
                Ok(Ev::Done(c, retire)) => {
                    done = Some((c, retire));
                    done_at = Some(Instant::now());
                }
                Ok(Ev::ErrDone) => err_done = true,
                Ok(Ev::OutEnd) => out_end = true,
                Ok(Ev::ErrEnd) => err_end = true,
                Ok(Ev::Ready) | Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => {
                    out_end = true;
                    err_end = true;
                }
            }
            if let Some((code, retire)) = done {
                // stderr llega por su lado: se espera su marcador un momento.
                if err_done || err_end || done_at.is_some_and(|t| t.elapsed() > Duration::from_secs(3)) {
                    return JobEnd::Done { code, out, err, reusable: err_done && !retire };
                }
                continue;
            }
            // ¿Se cerró el proceso a mitad? Se recoge lo que quede en las tuberías.
            // (Con la salida cerrada pero el proceso vivo, manda el límite de tiempo.)
            if died_at.is_none() && !self.alive() {
                died_at = Some(Instant::now());
            }
            if let Some(t) = died_at {
                if (out_end && err_end) || t.elapsed() > Duration::from_millis(500) {
                    let status = self.child.wait().ok().map(|s| (s.success(), s.code()));
                    return JobEnd::Died { status, out, err };
                }
                continue;
            }
            if timeout.is_some_and(|t| start.elapsed() > t) {
                return JobEnd::TimedOut { out, err };
            }
        }
    }

    /// ¿Sigue vivo algo que arrancó un trabajo (aparte de su consola)? Entonces este
    /// proceso no se reutiliza: «Cancelar» o el límite de tiempo de otro trabajo lo
    /// terminarían con él (taskkill /T).
    fn has_children(&self) -> bool {
        child_processes(self.pid())
    }

    /// Termina el proceso y lo que haya arrancado (cancelar, límite de tiempo).
    fn kill(mut self) {
        // Ya cerrado: nada de taskkill, el número de proceso podría ser ya de otro.
        if self.alive() {
            crate::ps::kill_tree(self.pid());
            let _ = self.child.kill();
        }
        let _ = self.child.wait();
    }

    /// Cierre amable: sin entrada, el bucle acaba solo. No se mata el árbol: lo que
    /// arrancó un trabajo y sigue abierto (explorer.exe) se queda.
    fn close(mut self) {
        drop(self.stdin.take());
        std::thread::spawn(move || {
            let until = Instant::now() + Duration::from_secs(5);
            while Instant::now() < until {
                if !matches!(self.child.try_wait(), Ok(None)) {
                    return;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            let _ = self.child.kill();
            let _ = self.child.wait();
        });
    }
}

#[cfg(windows)]
fn child_processes(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    // SAFETY: instantánea propia, recorrida con la estructura de su tamaño y cerrada al final.
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            // Sin poder mirarlo, lo prudente es no reutilizar el proceso.
            return true;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut found = false;
        let mut ok = Process32FirstW(snap, &mut entry) != 0;
        while ok {
            if entry.th32ParentProcessID == pid {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                if !name.eq_ignore_ascii_case("conhost.exe") {
                    found = true;
                    break;
                }
            }
            ok = Process32NextW(snap, &mut entry) != 0;
        }
        CloseHandle(snap);
        found
    }
}

#[cfg(not(windows))]
fn child_processes(_: u32) -> bool {
    false
}

/// Procesos de trabajos libres y desde cuándo.
static JOB_IDLE: LazyLock<Mutex<Vec<(JobHost, Instant)>>> = LazyLock::new(Default::default);
/// Si el proceso de trabajos no arranca (modo de lenguaje restringido, antivirus…),
/// no se vuelve a intentar en esta sesión: un proceso por trabajo, como antes.
static JOB_BROKEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn take_job_host() -> Result<JobHost, String> {
    loop {
        let next = JOB_IDLE.lock().unwrap_or_else(|e| e.into_inner()).pop();
        match next {
            Some((mut h, _)) => {
                if h.alive() {
                    return Ok(h);
                }
                h.kill();
            }
            None => break,
        }
    }
    JobHost::spawn().inspect_err(|e| {
        JOB_BROKEN.store(true, std::sync::atomic::Ordering::SeqCst);
        log::warn!("PowerShell de trabajos no disponible ({e}): se usa un proceso por trabajo");
    })
}

fn give_back_job_host(mut host: JobHost) {
    // Si sigue anotado en una tarea (no debería: se quita antes), un «Cancelar» de esa tarea lo mataría cuando ya
    // trabajase para otra. Mejor cerrarlo.
    if crate::ps::is_tracked(host.pid()) || !host.alive() {
        host.kill();
        return;
    }
    JOB_IDLE.lock().unwrap_or_else(|e| e.into_inner()).push((host, Instant::now()));
    static REAPER: std::sync::Once = std::sync::Once::new();
    REAPER.call_once(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(5));
            reap_job_hosts(JOB_IDLE_TTL);
        });
    });
}

/// Cierra los procesos de trabajos que llevan `ttl` sin usarse.
fn reap_job_hosts(ttl: Duration) {
    let expired: Vec<JobHost> = {
        let mut idle = JOB_IDLE.lock().unwrap_or_else(|e| e.into_inner());
        let (old, keep): (Vec<_>, Vec<_>) = idle.drain(..).partition(|(_, t)| t.elapsed() >= ttl);
        *idle = keep;
        old.into_iter().map(|(h, _)| h).collect()
    };
    for h in expired {
        log::debug!("PowerShell de trabajos cerrado por inactividad (pid {})", h.pid());
        h.close();
    }
}

/// ¿Puede ir este script por el modo trabajo? Un `\r` suelto partiría una línea en
/// dos al leerla PowerShell y descuadraría el protocolo.
fn job_safe(script: &str) -> bool {
    !script.replace("\r\n", "\n").contains('\r')
}

fn job_finished(script: &str, opts: crate::ps::Opts) -> Option<crate::ps::Finished> {
    if crate::rocketplus::rocket_only() || JOB_BROKEN.load(std::sync::atomic::Ordering::SeqCst) || !job_safe(script) {
        return None;
    }
    let mut host = take_job_host().ok()?;
    let pid = host.pid();
    if let Some(t) = opts.task {
        crate::ps::track(t, pid);
        // «Cancelar» pudo llegar entre la comprobación de `job` y el `track` (sin proceso que matar todavía): se mira
        // otra vez ya anotado. Cancelada: el trabajo no corre y el proceso vuelve, intacto, a la lista de libres.
        if crate::ps::is_cancelled(t) {
            crate::ps::untrack(t, pid);
            give_back_job_host(host);
            return Some(crate::ps::Finished { timed_out: false, status: None, stdout: String::new(), stderr: crate::ps::CANCELLED_MSG.into() });
        }
    }
    let end = host.run(script, opts.timeout);
    if let Some(t) = opts.task {
        crate::ps::untrack(t, pid);
    }
    let text = |b: &[u8]| String::from_utf8_lossy(b).trim().to_string();
    match end {
        JobEnd::NotSent => {
            host.kill();
            // No llegó a correr: se reintenta con un proceso propio.
            None
        }
        JobEnd::Done { code, out, err, reusable } => {
            if reusable && !host.has_children() {
                give_back_job_host(host);
            } else {
                host.close();
            }
            Some(crate::ps::Finished { timed_out: false, status: Some((code == 0, Some(code))), stdout: text(&out), stderr: text(&err) })
        }
        JobEnd::Died { status, out, err } => {
            log::debug!("PowerShell de trabajos se cerró con el trabajo (pid {pid}, {status:?}; exit o cancelado)");
            drop(host);
            Some(crate::ps::Finished { timed_out: false, status, stdout: text(&out), stderr: text(&err) })
        }
        JobEnd::TimedOut { out, err } => {
            host.kill();
            Some(crate::ps::Finished { timed_out: true, status: None, stdout: text(&out), stderr: text(&err) })
        }
    }
}

/// Ejecuta un script del catálogo con tarea en un PowerShell de trabajos.
/// `script` ya lleva el preámbulo de `ps::job_script`. `None` = no se pudo usar el
/// modo trabajo y el trabajo no ha corrido: el que llama usa un proceso propio.
pub fn job(script: &str, opts: crate::ps::Opts, detail: &str) -> Option<Result<String, String>> {
    if let Some(t) = opts.task {
        if crate::ps::is_cancelled(t) {
            return Some(Err(crate::ps::CANCELLED_MSG.into()));
        }
    }
    let start = Instant::now();
    let finished = job_finished(script, opts)?;
    Some(crate::ps::outcome("PowerShell", detail, opts, start, finished))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_scripts_and_isolates_variables() {
        assert_eq!(query("$x = 41; $x + 1", None, "t").unwrap(), "42");
        // La variable de la consulta anterior no existe en la siguiente.
        assert_eq!(query("\"[$x]\"", None, "t").unwrap(), "[]");
    }

    #[test]
    fn reports_errors_and_keeps_working() {
        let e = query("throw 'fallo controlado'", None, "t").unwrap_err();
        assert!(e.contains("fallo controlado"), "{e}");
        assert_eq!(query("'sigue vivo'", None, "t").unwrap(), "sigue vivo");
    }

    #[test]
    fn non_string_output_and_unicode() {
        assert_eq!(query("1 -eq 1", None, "t").unwrap(), "True");
        assert_eq!(query("'ñandú ✓'", None, "t").unwrap(), "ñandú ✓");
        assert_eq!(query("Write-Host 'ruido'; 'dato'", None, "t").unwrap(), "dato");
    }

    #[test]
    fn timeout_replaces_the_host() {
        let e = query("Start-Sleep -Seconds 20", Some(Duration::from_secs(1)), "t").unwrap_err();
        assert!(e.contains("más de 1 s"), "{e}");
        assert_eq!(query("'nuevo proceso'", None, "t").unwrap(), "nuevo proceso");
    }

    // ---------- Modo trabajo ----------

    use crate::ps::{self, Opts};

    /// Un trabajo en un proceso de trabajos propio de la prueba: (código, stdout, stderr).
    fn done(h: &mut JobHost, script: &str) -> (i32, String, String) {
        match h.run(&ps::job_script(script), Some(Duration::from_secs(60))) {
            JobEnd::Done { code, out, err, .. } => {
                (code, String::from_utf8_lossy(&out).trim().to_string(), String::from_utf8_lossy(&err).trim().to_string())
            }
            _ => panic!("el trabajo no terminó bien: {script}"),
        }
    }

    /// Hasta la posición en el script («At line:»), que cambia por el envoltorio.
    fn before_position(e: &str) -> String {
        let mut s = e.to_string();
        for m in ["At line:", "En línea:"] {
            if let Some(i) = s.find(m) {
                s.truncate(i);
            }
        }
        s
    }

    #[cfg(windows)]
    #[test]
    fn job_mode_gives_the_same_result_as_a_process_per_job() {
        let scripts = [
            "'hola ñandú ✓ — «sí»'",
            "Get-Item C:\\Windows | Select-Object Name,FullName,Attributes",
            "[pscustomobject]@{Nombre='Ñu';Valor=1}",
            "@{a=1;b='é'}",
            "1,2,3",
            "Write-Output 'uno'; Write-Host 'medio'; 'dos'",
            "'dato'; Write-Host 'último con Write-Host'",
            "Write-Warning 'cuidado'; 'tras el aviso'",
            "'antes'\nthrow 'falló: ñ'",
            "'hola'\nexit 3",
            "exit 3",
            "exit",
            "'x'; exit 0",
            "Get-Item C:\\noexiste\\x",
            "Write-Error 'malo'",
            "Get-Item C:\\noexiste -ErrorAction Continue\n'sigue'",
            "Get-Item C:\\noexiste -ErrorAction Continue\nthrow 'luego'",
            "cmd /c \"echo aviso 1>&2\"; throw 'x'",
            "cmd /c \"echo aviso 1>&2\"; 'ok'",
            "[Console]::Error.WriteLine('directo'); exit 2",
            "cmd /c exit 5",
            "'antes'; [Environment]::Exit(4)",
            "$null",
            "''",
            "$v = 5; \"[$v]\"",
        ];
        let opts = Opts::task("test-job-compare", Some(Duration::from_secs(60)));
        for s in scripts {
            let per = ps::process_finished(s, opts).unwrap();
            let job = job_finished(&ps::job_script(s), opts).expect("modo trabajo");
            assert_eq!(per.status, job.status, "código: {s}");
            assert_eq!(per.stdout, job.stdout, "salida: {s}");
            assert_eq!(before_position(&per.stderr), before_position(&job.stderr), "errores: {s}");
            let start = Instant::now();
            let a = ps::outcome("PowerShell", "t", opts, start, per);
            let b = ps::outcome("PowerShell", "t", opts, start, job);
            // Lo que ve la interfaz, y la última línea (la que se guarda como $Previous).
            assert_eq!(a, b, "resultado: {s}");
            let last = |r: &Result<String, String>| r.as_ref().ok().and_then(|o| o.lines().last().map(|l| l.trim().to_string()));
            assert_eq!(last(&a), last(&b), "última línea: {s}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn job_host_runs_many_jobs_in_one_process() {
        let mut h = JobHost::spawn().unwrap();
        let pid = h.pid().to_string();
        assert_eq!(done(&mut h, "$PID"), (0, pid.clone(), String::new()));
        assert_eq!(done(&mut h, "'ñandú ✓ — «sí»'").1, "ñandú ✓ — «sí»");
        assert_eq!(done(&mut h, "Write-Host 'por Write-Host'").1, "por Write-Host");

        let (code, _, err) = done(&mut h, "throw 'fallo controlado'");
        assert_eq!(code, 1);
        assert!(err.contains("fallo controlado"), "{err}");
        assert_eq!(done(&mut h, "$PID").1, pid, "un throw no cambia de proceso");

        // exit 3 cierra el proceso con el código 3, como el suyo propio; lo escrito antes llega.
        match h.run(&ps::job_script("'antes'\nexit 3"), Some(Duration::from_secs(60))) {
            JobEnd::Died { status, out, .. } => {
                assert_eq!(status, Some((false, Some(3))));
                assert_eq!(String::from_utf8_lossy(&out).trim(), "antes");
            }
            _ => panic!("exit 3 debía cerrar el proceso con su código"),
        }
        h.kill();
    }

    #[cfg(windows)]
    #[test]
    fn exit_gives_its_code_and_the_next_job_still_works() {
        let opts = Opts::task("test-job-exit", Some(Duration::from_secs(60)));
        // Lo mismo que con un proceso propio: sin stderr, el error es la salida; sin nada, el código.
        assert_eq!(ps::powershell_job("'antes'\nexit 3", opts).unwrap_err(), "antes");
        assert_eq!(ps::powershell_job("exit 3", opts).unwrap_err(), "Código de salida Some(3)");
        assert_eq!(ps::powershell_job("'después'", opts).unwrap(), "después");
    }

    #[cfg(windows)]
    #[test]
    fn nothing_leaks_from_one_job_to_the_next() {
        let mut h = JobHost::spawn().unwrap();
        let (code, out, _) = done(
            &mut h,
            "$x = 1; $global:g = 2; function global:Fx { 'f' }; Set-Location C:\\Windows\n\
             $env:ADMINOPS_TEST_LEAK = 'si'\n\
             cmd /c exit 7; Write-Error 'nada' -ErrorAction Continue; 'ok'",
        );
        assert_eq!((code, out.as_str()), (0, "ok"));
        let (_, out, _) = done(
            &mut h,
            "\"[$x][$g][$(Test-Path function:Fx)][$env:ADMINOPS_TEST_LEAK][$($Error.Count)][$LASTEXITCODE][$aoMarker][$aoLines][$aoKeepVars]\"\n\
             (Get-Location).Path -ne 'C:\\Windows'\n[Console]::OutputEncoding.CodePage\n'ñ'",
        );
        assert_eq!(out.replace("\r\n", "\n"), "[][][False][][0][][][][]\nTrue\n65001\nñ");

        // Un trabajo que cambia la codificación de la consola no deja el proceso para otro.
        match h.run(&ps::job_script("[Console]::OutputEncoding = [Text.Encoding]::ASCII; 'x'"), Some(Duration::from_secs(60))) {
            JobEnd::Done { code: 0, reusable, .. } => assert!(!reusable),
            _ => panic!("el trabajo no terminó bien"),
        }
        h.kill();
    }

    #[cfg(windows)]
    #[test]
    fn job_over_its_time_limit_is_stopped_and_replaced() {
        let opts = Opts::task("test-job-timeout", Some(Duration::from_secs(1)));
        let start = Instant::now();
        let e = ps::powershell_job("Start-Sleep -Seconds 20", opts).unwrap_err();
        assert_eq!(e, "PowerShell tardó más de 1 s y se detuvo.");
        assert!(start.elapsed() < Duration::from_secs(15));
        let opts = Opts::task("test-job-timeout", Some(Duration::from_secs(30)));
        assert_eq!(ps::powershell_job("'otro proceso'", opts).unwrap(), "otro proceso");
    }

    #[cfg(windows)]
    #[test]
    fn cancel_stops_a_job_and_the_next_one_works() {
        let h = std::thread::spawn(|| ps::powershell_job("Start-Sleep -Seconds 30", Opts::task("test-job-cancel", None)));
        let start = Instant::now();
        while !ps::cancel("test-job-cancel") {
            assert!(start.elapsed() < Duration::from_secs(20), "el trabajo nunca arrancó");
            std::thread::sleep(Duration::from_millis(50));
        }
        assert_eq!(h.join().unwrap().unwrap_err(), ps::CANCELLED_MSG);
        ps::finish_task("test-job-cancel");
        assert_eq!(ps::powershell_job("'tras cancelar'", Opts::task("test-job-cancel", Some(Duration::from_secs(30)))).unwrap(), "tras cancelar");
    }

    #[cfg(windows)]
    #[test]
    fn idle_job_hosts_are_closed() {
        let h = JobHost::spawn().unwrap();
        let pid = h.pid();
        give_back_job_host(h);
        reap_job_hosts(Duration::ZERO);
        assert!(JOB_IDLE.lock().unwrap().iter().all(|(h, _)| h.pid() != pid));
    }

    /// Medida: 10 «ejecutar» con tarea seguidos (cargo test --lib ten_runs -- --nocapture).
    #[cfg(windows)]
    #[test]
    fn ten_runs_with_a_task_pool_vs_process_per_job() {
        let script = format!("{}'Completado'", crate::target_user::script_prelude());
        let opts = Opts::task("test-job-bench", Some(Duration::from_secs(60)));
        let start = Instant::now();
        let mut h = JobHost::spawn().unwrap();
        for _ in 0..10 {
            assert_eq!(done(&mut h, &script).1, "Completado");
        }
        let pool = start.elapsed();
        h.close();
        let start = Instant::now();
        for _ in 0..10 {
            assert_eq!(ps::powershell_process(&script, opts).unwrap(), "Completado");
        }
        let per = start.elapsed();
        println!("10 ejecutar con tarea: modo trabajo {} ms (con su arranque) · un proceso por trabajo {} ms", pool.as_millis(), per.as_millis());
    }
}
