//! Motor de ajustes: catálogo, diario de cambios, puntos de restauración y los
//! comandos que la UI puede invocar.

pub mod appx;
mod catalog;
pub mod profiles;
mod engine;
pub(crate) mod journal;
pub mod model;
pub mod preview;
pub(crate) mod registry;
mod restore;
pub mod roundtrip;
#[cfg(test)]
mod script_checks;
pub(crate) mod service;
pub mod startup;

use engine::Status;
use journal::{entry, Entry, Op};
use model::{Kind, Risk, Tweak};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use crate::task::Task;
use tauri::State;

/// No crear más de un punto de restauración automático cada 30 min: aplicar
/// cinco ajustes seguidos no debe generar cinco puntos.
const RESTORE_POINT_COOLDOWN: Duration = Duration::from_secs(30 * 60);

/// Cuándo crear un punto de restauración antes de cambiar el sistema (Ajustes → General):
/// 0 = solo antes de cambios con riesgo (por defecto), 1 = antes de cualquier cambio, 2 = nunca.
static RP_POLICY: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

pub fn set_restore_point_policy(policy: &str) {
    let v = match policy {
        "always" => 1,
        "never" => 2,
        _ => 0,
    };
    RP_POLICY.store(v, std::sync::atomic::Ordering::Relaxed);
}

/// Cada cuánto, como mucho, se vuelve a mirar si Windows deshizo algún ajuste aplicado (ver `recheck_applied`).
const RECHECK_EVERY: Duration = Duration::from_secs(10 * 60);

/// Prefijo de error que la UI reconoce para ofrecer "continuar sin punto de restauración".
const RP_FAILED: &str = "RESTORE_POINT_FAILED::";

pub struct TweakState {
    catalog: Vec<Tweak>,
    journal: Mutex<journal::Journal>,
    last_restore_point: Mutex<Option<Instant>>,
    build: u32,
    /// Para avisar a la interfaz de cada cambio que se puede deshacer (botón en el aviso).
    app: Option<tauri::AppHandle>,
}

/// Como `record_app`, pero con cómo estaba antes: la entrada se puede deshacer («Volver a como estaba» en el historial).
pub fn record_undoable<T>(app: &tauri::AppHandle, title: &str, backups: Vec<journal::Backup>, result: &Result<T, String>) {
    use tauri::Manager;
    if let Some(state) = app.try_state::<TweakState>() {
        let r: Result<(), String> = result.as_ref().map(|_| ()).map_err(|e| e.clone());
        state.log_change(title, backups, &r);
    }
}

/// Apunta en el diario (y así en el caso y el informe) lo que hizo un comando que cambia el equipo.
pub fn record_app<T>(app: &tauri::AppHandle, title: &str, result: &Result<T, String>) {
    use tauri::Manager;
    if let Some(state) = app.try_state::<TweakState>() {
        state.record(journal::Op::Run, title, result);
    }
}

impl TweakState {
    pub fn new(app: &tauri::AppHandle) -> Self {
        Self { app: Some(app.clone()), ..Self::with_data_dir(crate::paths::machine_data_dir(app)) }
    }

    /// Estado con el diario en `dir` (modo línea de comandos y pruebas).
    pub fn with_data_dir(dir: std::path::PathBuf) -> Self {
        let build = registry::read_string(r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "CurrentBuildNumber")
            .and_then(|b| b.parse().ok())
            .unwrap_or(0);
        Self {
            catalog: catalog::load(),
            journal: Mutex::new(journal::Journal::load(dir.join("journal.json"))),
            last_restore_point: Mutex::new(None),
            build,
            app: None,
        }
    }

    pub(crate) fn find(&self, id: &str) -> Result<&Tweak, String> {
        self.catalog.iter().find(|t| t.id == id).ok_or_else(|| format!("Ajuste desconocido: {id}"))
    }

    /// Todo el catálogo (para las pruebas de «Ver el comando»).
    #[cfg(test)]
    pub fn all(&self) -> &[Tweak] {
        &self.catalog
    }

    /// Para los arreglos de la bandeja: decide si hace falta administrador antes de ejecutar.
    pub fn tweak_needs_admin(&self, id: &str) -> bool {
        self.find(id).map(|t| t.needs_admin()).unwrap_or(false)
    }

    fn check_can_modify(&self, t: &Tweak) -> Result<(), String> {
        if !t.supported_on(self.build) {
            return Err(format!("No compatible con esta versión de Windows (build {}).", self.build));
        }
        if t.needs_admin() && !crate::elevation::is_elevated() {
            return Err("Requiere ejecutar AdminOps como administrador.".into());
        }
        Ok(())
    }

    /// Tareas que puede ejecutar el mantenimiento programado: solo limpiezas.
    pub fn maintenance_tasks(&self) -> Vec<(String, String)> {
        self.catalog
            .iter()
            .filter(|t| t.category == "cleanup" && t.kind == Kind::Action && t.supported_on(self.build))
            .map(|t| (t.id.clone(), t.name.clone()))
            .collect()
    }

    /// Ejecuta una limpieza sin interfaz (mantenimiento programado) y la anota en el diario.
    pub fn run_maintenance_task(&self, id: &str) -> Result<String, String> {
        let t = self.find(id)?;
        if t.category != "cleanup" || t.kind != Kind::Action {
            return Err(format!("{id} no es una tarea de limpieza."));
        }
        self.check_can_modify(t)?;
        let mut e = entry(Op::Run, Some(&t.id), &format!("{} (mantenimiento programado)", t.name));
        let (result, measure) = crate::measure::around(t.measure.as_deref(), || engine::run_action(t, None));
        match &result {
            Ok(msg) => {
                e.message = Some(msg.clone());
                e.measure = measure;
            }
            Err(err) => {
                e.ok = false;
                e.message = Some(err.clone());
            }
        }
        self.log(e);
        result
    }

    fn log(&self, e: Entry) -> u64 {
        let (id, undoable) = {
            let mut j = self.journal.lock().unwrap_or_else(|e| e.into_inner());
            let id = j.push(e);
            (id, j.get(id).map(|x| (x.undoable, x.title.clone())))
        };
        if let (Some(app), Some((true, title))) = (&self.app, undoable) {
            use tauri::Emitter;
            let _ = app.emit("undoable-change", serde_json::json!({ "id": id, "title": title }));
        }
        id
    }

    /// Vuelve a mirar (detect) los ajustes que AdminOps aplicó y siguen sin deshacer, y marca en el Historial los que
    /// Windows o una actualización han cambiado de vuelta. Como mucho una vez cada 10 minutos. Devuelve `true` si
    /// cambió alguna marca. No toca nada del equipo: solo lee y anota en el diario.
    pub fn recheck_applied(&self) -> bool {
        static LAST: Mutex<Option<Instant>> = Mutex::new(None);
        {
            let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
            if last.is_some_and(|t| t.elapsed() < RECHECK_EVERY) {
                return false;
            }
            *last = Some(Instant::now());
        }
        let applied = self.journal.lock().unwrap_or_else(|e| e.into_inner()).applied_tweaks();
        let me = crate::target_user::get().map(|t| t.sid.clone());
        // Solo los ajustes (no las tareas puntuales) que este Windows admite; un tope por si el diario es enorme.
        // Un ajuste de usuario aplicado a otro usuario (o sin saber a cuál) no se compara con el de esta sesión.
        let todo: Vec<(u64, &Tweak)> = applied
            .iter()
            .filter_map(|(id, tweak)| self.find(tweak).ok().filter(|t| t.kind == Kind::Toggle && t.supported_on(self.build)).map(|t| (*id, t)))
            .filter(|(id, t)| {
                if !t.is_user_scoped() {
                    return true;
                }
                let who = self.journal.lock().unwrap_or_else(|e| e.into_inner()).user_sid_of(*id);
                who.is_some() && who == me
            })
            .take(80)
            .collect();
        // La detección por script lanza PowerShell: de pocos en pocos.
        let mut seen: Vec<(u64, Status)> = Vec::new();
        for chunk in todo.chunks(6) {
            let found: Vec<Status> = std::thread::scope(|s| {
                let handles: Vec<_> = chunk.iter().map(|(_, t)| s.spawn(|| engine::detect(t))).collect();
                handles.into_iter().map(|h| h.join().unwrap_or(Status::Unknown)).collect()
            });
            seen.extend(chunk.iter().map(|(id, _)| *id).zip(found));
        }
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
        let mut j = self.journal.lock().unwrap_or_else(|e| e.into_inner());
        let keep: Vec<u64> = applied.iter().map(|(id, _)| *id).collect();
        let mut changed = j.clear_stale_marks(&keep);
        for (id, status) in seen {
            changed |= match status {
                Status::NotApplied | Status::Partial => j.set_windows_undid(id, Some(now)),
                Status::Applied => j.set_windows_undid(id, None),
                // Sin poder decidir (falló la detección) o sin estado: la marca se queda como estaba.
                _ => false,
            };
        }
        changed
    }

    /// Apunta en el diario un cambio hecho fuera del catálogo junto con lo
    /// necesario para deshacerlo (valor anterior del registro, tipo de inicio
    /// de un servicio, tarea habilitada…). Así sale con su «Deshacer».
    pub fn log_change(&self, title: &str, backups: Vec<journal::Backup>, result: &Result<(), String>) -> u64 {
        let mut e = entry(Op::Apply, None, title);
        match result {
            Ok(()) => e.backups = backups,
            Err(err) => {
                e.ok = false;
                e.message = Some(err.clone());
            }
        }
        self.log(e)
    }

    /// Ejecuta una tarea del catálogo (reparación, limpieza) desde otra parte de AdminOps.
    pub fn run_catalog(&self, id: &str) -> Result<String, String> {
        let t = self.find(id)?;
        self.check_can_modify(t)?;
        run_logged(self, t, None)
    }

    /// Aplica o ejecuta un elemento del catálogo, según sea un ajuste o una tarea.
    /// Lo usa el botón «Arreglar» de los hallazgos del diagnóstico.
    pub fn fix_catalog(&self, id: &str) -> Result<String, String> {
        let t = self.find(id)?;
        self.check_can_modify(t)?;
        match t.kind {
            Kind::Action => run_logged(self, t, None),
            _ => apply_logged(self, t, None).map(|m| {
            crate::measure::with_message(if t.reboot { "Aplicado. Reinicia para que surta efecto." } else { "Aplicado." }, m.as_ref())
        }),
        }
    }

    /// Registra en el diario una operación ajena al catálogo (finalizar un
    /// proceso, actualizar software…). No se puede deshacer.
    pub fn record<T>(&self, op: Op, title: &str, result: &Result<T, String>) {
        self.record_measured(op, title, result, None);
    }

    /// Como `record`, con lo que midió la acción antes y después (solo si salió bien).
    pub fn record_measured<T>(&self, op: Op, title: &str, result: &Result<T, String>, measure: Option<crate::measure::Measure>) {
        let mut e = entry(op, None, title);
        match result {
            Ok(_) => e.measure = measure,
            Err(err) => {
                e.ok = false;
                e.message = Some(err.clone());
            }
        }
        self.log(e);
    }

    /// Apunta en el diario una medida suelta (p. ej. el arranque, que solo se
    /// puede medir tras reiniciar): «Arranque: 1 min 40 s → 38 s».
    pub fn record_measure_note(&self, title: &str, measure: crate::measure::Measure) {
        let mut e = entry(Op::Run, None, title);
        e.measure = Some(measure);
        self.log(e);
    }

    /// Cuántos ajustes (toggle) del catálogo están aplicados ahora mismo.
    pub fn applied_count(&self) -> usize {
        let toggles: Vec<&Tweak> = self.catalog.iter().filter(|t| t.kind == Kind::Toggle).collect();
        std::thread::scope(|s| {
            let handles: Vec<_> = toggles.iter().map(|t| s.spawn(|| engine::detect(t))).collect();
            handles.into_iter().filter_map(|h| h.join().ok()).filter(|st| *st == Status::Applied).count()
        })
    }

    /// Entradas del diario desde `since` (segundos epoch), de más antigua a más reciente.
    /// Historial antiguo fuera (ver `Journal::prune_before`).
    pub fn prune_journal(&self, before: u64) -> usize {
        self.journal.lock().unwrap_or_else(|e| e.into_inner()).prune_before(before)
    }

    pub fn journal_len(&self) -> usize {
        self.journal.lock().unwrap_or_else(|e| e.into_inner()).len()
    }

    pub fn journal_since(&self, since: u64) -> Vec<Entry> {
        let mut v: Vec<Entry> = self.journal.lock().unwrap_or_else(|e| e.into_inner()).newest_first().into_iter().filter(|e| e.timestamp >= since).collect();
        v.reverse();
        v
    }
}

/// Crea un punto de restauración salvo que ya haya uno reciente de esta sesión.
/// Devuelve si lo creó. Si falla, el error lleva el prefijo `RP_FAILED`.
fn ensure_restore_point(state: &TweakState, task: &Task, what: &str, tweak_id: Option<&str>, risky: bool) -> Result<bool, String> {
    match RP_POLICY.load(std::sync::atomic::Ordering::Relaxed) {
        2 => return Ok(false),
        0 if !risky => return Ok(false),
        _ => {}
    }
    let recent = state.last_restore_point.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|i| i.elapsed() < RESTORE_POINT_COOLDOWN);
    if recent {
        return Ok(false);
    }
    task.step("Creando punto de restauración (puede tardar 1–2 minutos)…");
    let desc = format!("AdminOps: antes de '{what}'");
    let mut e = entry(Op::RestorePoint, tweak_id, &desc);
    let result = restore::create(&desc, task);
    if let Err(err) = &result {
        e.ok = false;
        e.message = Some(err.clone());
    }
    state.log(e);
    match result {
        Ok(()) => {
            *state.last_restore_point.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
            Ok(true)
        }
        Err(err) => Err(format!("{RP_FAILED}{err}")),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TweakView {
    id: String,
    name: String,
    description: String,
    category: String,
    risk: Risk,
    kind: Kind,
    note: Option<String>,
    reboot: bool,
    /// Cuánto tarda: el del catálogo, o al momento / unos segundos según lo que hace.
    eta: String,
    closes: Option<String>,
    needs_admin: bool,
    supported: bool,
    status: Status,
    /// Hay una aplicación hecha por AdminOps que se puede deshacer exactamente.
    has_backup: bool,
    changes: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpResult {
    status: Status,
    message: String,
    restore_point_created: bool,
    /// Lo medido antes y después, si la acción mide algo.
    measure: Option<crate::measure::Measure>,
}

fn view(state: &TweakState, t: &Tweak, status: Status) -> TweakView {
    TweakView {
        id: t.id.clone(),
        name: t.name.clone(),
        description: t.description.clone(),
        category: t.category.clone(),
        risk: t.risk,
        kind: t.kind,
        note: t.note.clone(),
        reboot: t.reboot,
        eta: t.eta.clone().unwrap_or_else(|| if t.script.is_some() { "unos segundos".into() } else { "al momento".into() }),
        closes: t.closes.clone(),
        needs_admin: t.needs_admin(),
        supported: t.supported_on(state.build),
        status,
        has_backup: state.journal.lock().unwrap_or_else(|e| e.into_inner()).pending_apply(&t.id).is_some(),
        changes: engine::describe(t),
    }
}

/// Cómo están unos ajustes concretos (para el enlace entre equipos: solo los que se pueden cambiar a distancia).
pub(crate) fn views_of(state: &TweakState, ids: &[&str]) -> Vec<TweakView> {
    ids.iter().filter_map(|id| state.find(id).ok()).map(|t| view(state, t, engine::detect(t))).collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TweakIndex {
    id: String,
    name: String,
    description: String,
    category: String,
    risk: model::Risk,
    note: Option<String>,
    /// Cuánto tarda, qué cierra y si reinicia (los botones de «Resolver un problema» lo dicen antes de pulsar).
    eta: String,
    closes: Option<String>,
    reboot: bool,
}

/// Nombre y categoría de todo el catálogo, sin detectar el estado (para la búsqueda global).
#[tauri::command]
pub fn tweak_index(state: State<'_, TweakState>) -> Vec<TweakIndex> {
    state
        .catalog
        .iter()
        .map(|t| TweakIndex {
            id: t.id.clone(),
            name: t.name.clone(),
            description: t.description.clone(),
            category: t.category.clone(),
            risk: t.risk,
            note: t.note.clone(),
            eta: t.eta.clone().unwrap_or_else(|| if t.script.is_some() { "unos segundos".into() } else { "al momento".into() }),
            closes: t.closes.clone(),
            reboot: t.reboot,
        })
        .collect()
}

#[tauri::command(async)]
pub fn list_tweaks(category: Option<String>, state: State<'_, TweakState>) -> Result<Vec<TweakView>, String> {
    let selected: Vec<&Tweak> = state
        .catalog
        .iter()
        .filter(|t| category.as_ref().is_none_or(|c| &t.category == c))
        .collect();
    // La detección por script lanza PowerShell (~300 ms): en paralelo.
    let statuses: Vec<Status> = std::thread::scope(|s| {
        let handles: Vec<_> = selected.iter().map(|t| s.spawn(|| engine::detect(t))).collect();
        handles.into_iter().map(|h| h.join().unwrap_or(Status::Unknown)).collect()
    });
    Ok(selected.iter().zip(statuses).map(|(t, st)| view(&state, t, st)).collect())
}

#[tauri::command(async)]
pub fn apply_tweak(
    app: tauri::AppHandle,
    id: String,
    skip_restore_point: bool,
    state: State<'_, TweakState>,
) -> Result<OpResult, String> {
    let t = state.find(&id)?;
    let task = Task::new(&app, format!("tweak:{id}")).named(t.name.clone());
    if t.kind != Kind::Toggle {
        return Err("Esto es una tarea puntual, no un ajuste.".into());
    }
    state.check_can_modify(t)?;

    let restore_point_created =
        !skip_restore_point && ensure_restore_point(&state, &task, &t.name, Some(&t.id), t.risk >= Risk::Medium)?;
    task.step(format!("Aplicando {}…", t.name));

    let measure = apply_logged(&state, t, Some(&task))?;
    let message = if t.reboot { "Aplicado. Reinicia para que surta efecto." } else { "Aplicado." };
    Ok(OpResult { status: engine::detect(t), message: crate::measure::with_message(message, measure.as_ref()), restore_point_created, measure })
}

/// Aplica un ajuste y lo registra en el diario (sin punto de restauración).
fn apply_logged(state: &TweakState, t: &Tweak, task: Option<&Task>) -> Result<Option<crate::measure::Measure>, String> {
    let mut e = entry(Op::Apply, Some(&t.id), &t.name);
    let (applied, measure) = crate::measure::around(t.measure.as_deref(), || engine::apply(t, task));
    match applied {
        Ok(backups) => {
            e.backups = backups;
            e.measure = measure.clone();
            state.log(e);
            Ok(measure)
        }
        Err(err) => {
            e.ok = false;
            e.message = Some(err.clone());
            state.log(e);
            Err(err)
        }
    }
}

/// Deshace la última aplicación hecha por AdminOps usando su copia del diario.
/// `Ok(false)` si no había nada que deshacer.
fn revert_logged(state: &TweakState, t: &Tweak, task: Option<&Task>) -> Result<bool, String> {
    let pending = state.journal.lock().unwrap_or_else(|e| e.into_inner()).pending_apply(&t.id).map(|e| (e.id, e.backups.clone()));
    let Some((entry_id, backups)) = pending else { return Ok(false) };
    let result = engine::restore(Some(t), &backups, task);
    finish_revert(state, Some(t), &t.name, Some(entry_id), result).map(|_| true)
}

/// Ejecuta una tarea puntual y la registra en el diario.
fn run_logged(state: &TweakState, t: &Tweak, task: Option<&Task>) -> Result<String, String> {
    run_logged_measured(state, t, task).map(|(msg, _)| msg)
}

/// Igual que `run_logged`, y además devuelve lo medido antes y después.
fn run_logged_measured(state: &TweakState, t: &Tweak, task: Option<&Task>) -> Result<(String, Option<crate::measure::Measure>), String> {
    let mut e = entry(Op::Run, Some(&t.id), &t.name);
    let (result, measure) = crate::measure::around(t.measure.as_deref(), || engine::run_action(t, task));
    match &result {
        Ok(msg) => {
            e.message = Some(msg.clone());
            e.measure = measure.clone();
        }
        Err(err) => {
            e.ok = false;
            e.message = Some(err.clone());
        }
    }
    state.log(e);
    // El aviso dice la diferencia en vez de «Hecho»; el diario guarda lo que dijo la acción.
    result.map(|msg| (crate::measure::with_message(&msg, measure.as_ref()), measure))
}

/// Deshace un ajuste: con la copia exacta del diario si AdminOps lo aplicó,
/// o con los valores de fábrica del catálogo si ya venía aplicado.
#[tauri::command(async)]
pub fn revert_tweak(app: tauri::AppHandle, id: String, state: State<'_, TweakState>) -> Result<OpResult, String> {
    let t = state.find(&id)?;
    state.check_can_modify(t)?;
    let task = Task::new(&app, format!("tweak:{id}")).named(t.name.clone());
    task.step(format!("Deshaciendo {}…", t.name));
    let pending = state.journal.lock().unwrap_or_else(|e| e.into_inner()).pending_apply(&t.id).map(|e| (e.id, e.backups.clone()));
    let result = match &pending {
        Some((_, backups)) => engine::restore(Some(t), backups, Some(&task)),
        None => engine::revert_to_defaults(t, Some(&task)),
    };
    finish_revert(&state, Some(t), &t.name, pending.map(|p| p.0), result)
}

/// Deshace una entrada concreta del historial (ajuste, cambio de Inicio o app quitada).
#[tauri::command(async)]
pub fn revert_entry(app: tauri::AppHandle, entry_id: u64, state: State<'_, TweakState>) -> Result<OpResult, String> {
    let e = state.journal.lock().unwrap_or_else(|e| e.into_inner()).get(entry_id).cloned().ok_or("Entrada no encontrada")?;
    if !e.undoable || e.reverted {
        return Err("Esta entrada no se puede deshacer.".into());
    }
    let tweak = match e.tweak_id.as_deref() {
        Some(id) => Some(state.find(id)?),
        None => None,
    };
    match tweak {
        Some(t) => state.check_can_modify(t)?,
        None if !crate::elevation::is_elevated() && needs_admin(&e.backups) => {
            return Err("Requiere ejecutar AdminOps como administrador.".into())
        }
        None => {}
    }
    // Los accesos directos y las preferencias de impresión de un usuario se deshacen «como el usuario de la sesión»:
    // con la sesión de otro, se le pondría a él lo de antes del primero.
    let per_user = e.backups.iter().any(|b| matches!(b, journal::Backup::Shortcuts { .. } | journal::Backup::PrintPrefs { all: false, .. }));
    if per_user {
        let now = crate::target_user::get().map(|t| t.sid.as_str());
        if let (Some(was), Some(now)) = (e.user_sid.as_deref(), now) {
            if was != now {
                return Err("Esto se cambió con la sesión de otra cuenta: para deshacerlo, abre AdminOps con esa cuenta en la sesión.".into());
            }
        }
    }
    let task = Task::new(&app, format!("entry:{entry_id}"));
    task.step(format!("Deshaciendo {}…", e.title));
    let result = engine::restore(tweak, &e.backups, Some(&task));
    finish_revert(&state, tweak, &e.title, Some(entry_id), result)
}

fn needs_admin(backups: &[journal::Backup]) -> bool {
    backups.iter().any(|b| match b {
        journal::Backup::Registry { path, .. } => !path.to_ascii_uppercase().starts_with("HKCU"),
        // La lista de idiomas es del usuario: no hace falta administrador.
        journal::Backup::Languages { .. } => false,
        // Cerrar y abrir OneDrive del usuario no pide administrador, salvo si hay que hacerlo en la sesión de otra cuenta.
        journal::Backup::OneDrivePause { .. } => crate::target_user::hkcu_redirect().is_some(),
        // Archivos del propio usuario.
        journal::Backup::FileRename { .. } => false,
        // Los accesos y las preferencias del usuario se deshacen como él (administrador solo si es otra cuenta); los del
        // Escritorio público y las de la impresora para todos, en modo técnico.
        journal::Backup::Shortcuts { items } => items.iter().any(|i| i.shared) || crate::target_user::hkcu_redirect().is_some(),
        journal::Backup::PrintPrefs { all, .. } => *all || crate::target_user::hkcu_redirect().is_some(),
        _ => true,
    })
}

fn finish_revert(
    state: &TweakState,
    t: Option<&Tweak>,
    title: &str,
    applied_entry: Option<u64>,
    result: Result<(), String>,
) -> Result<OpResult, String> {
    let mut e = entry(Op::Revert, t.map(|t| t.id.as_str()), title);
    match result {
        Ok(()) => {
            if let Some(id) = applied_entry {
                state.journal.lock().unwrap_or_else(|e| e.into_inner()).mark_reverted(id);
            } else {
                e.message = Some("Sin copia previa: restaurados valores de fábrica.".into());
            }
            // Lo que quedó sin deshacer a propósito (la carpeta de escaneos con archivos dentro).
            let note = crate::scanfolder::take_undo_note();
            if let Some(n) = &note {
                e.message = Some(n.clone());
            }
            state.log(e);
            let reboot = t.is_some_and(|t| t.reboot);
            let mut message = if reboot { "Deshecho. Reinicia para que surta efecto.".to_string() } else { "Deshecho.".to_string() };
            if let Some(n) = note {
                message.push(' ');
                message.push_str(&n);
            }
            let status = t.map_or(Status::Action, engine::detect);
            Ok(OpResult { status, message, restore_point_created: false, measure: None })
        }
        Err(err) => {
            e.ok = false;
            e.message = Some(err.clone());
            state.log(e);
            Err(err)
        }
    }
}

#[tauri::command(async)]
pub fn run_action(app: tauri::AppHandle, id: String, state: State<'_, TweakState>) -> Result<OpResult, String> {
    let t = state.find(&id)?;
    if t.kind != Kind::Action {
        return Err("Esto es un ajuste, no una tarea.".into());
    }
    state.check_can_modify(t)?;
    let task = Task::new(&app, format!("tweak:{id}")).named(t.name.clone());
    task.step(format!("Ejecutando {}…", t.name));
    run_logged_measured(&state, t, Some(&task)).map(|(message, measure)| OpResult { status: Status::Action, message, restore_point_created: false, measure })
}

#[tauri::command]
pub fn get_journal(state: State<'_, TweakState>) -> Vec<Entry> {
    let mut list = state.journal.lock().unwrap_or_else(|e| e.into_inner()).newest_first();
    // Las rutas de los accesos directos llevan el nombre del usuario: a la pantalla van tapadas (para deshacer se
    // usa la entrada guardada, por su id).
    for e in &mut list {
        for b in &mut e.backups {
            if let journal::Backup::Shortcuts { items } = b {
                for it in items {
                    it.lnk = crate::escalate::scrub(&it.lnk);
                    it.target = crate::escalate::scrub(&it.target);
                    it.workdir = crate::escalate::scrub(&it.workdir);
                }
            }
        }
    }
    list
}

/// Historial y Diagnóstico: vuelve a mirar los ajustes aplicados y marca los que Windows cambió de vuelta.
/// `true` si cambió alguna marca (la pantalla vuelve a leer el Historial).
#[tauri::command(async)]
pub fn recheck_applied(state: State<'_, TweakState>) -> bool {
    state.recheck_applied()
}

#[tauri::command(async)]
pub fn create_restore_point(app: tauri::AppHandle, state: State<'_, TweakState>) -> Result<(), String> {
    if !crate::elevation::is_elevated() {
        return Err("Requiere ejecutar AdminOps como administrador.".into());
    }
    let desc = "AdminOps: punto manual";
    let mut e = entry(Op::RestorePoint, None, desc);
    let task = Task::new(&app, "restore-point");
    task.step("Creando punto de restauración (puede tardar 1–2 minutos)…");
    let result = restore::create(desc, &task);
    match &result {
        Ok(()) => *state.last_restore_point.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now()),
        Err(err) => {
            e.ok = false;
            e.message = Some(err.clone());
        }
    }
    state.log(e);
    result
}

#[tauri::command(async)]
pub fn list_restore_points() -> Result<Vec<restore::RestorePoint>, String> {
    if !crate::elevation::is_elevated() {
        return Err("Requiere ejecutar AdminOps como administrador.".into());
    }
    restore::list()
}

#[tauri::command]
pub fn open_system_restore() -> Result<(), String> {
    restore::open_wizard()
}

/// Ejecuta el arreglo de un hallazgo del diagnóstico (botón «Arreglar»).
#[tauri::command(async)]
pub fn fix_finding(id: String, state: State<'_, TweakState>) -> Result<String, String> {
    state.fix_catalog(&id)
}
