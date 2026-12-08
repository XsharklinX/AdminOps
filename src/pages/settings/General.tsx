// Ajustes: Inicio y ventana, Avisos, Datos y copias, y piezas de Seguridad y Portales y red.
import { AlertRules } from "./AlertRules";
import { CheckCircle2, Download, HardDrive, Sparkles, Upload } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { NAV, DISABLED_PAGES } from "../../components/Sidebar";
import { useToast } from "../../components/feedback";
import { ViewCommand } from "../../components/ActionCommand";
import { Button, Card, Explain, inputClass, resetIntros, Toggle } from "../../components/ui";
import { openOnboarding } from "../../lib/navigate";
import { api, appApi, appcareApi, configApi, logQuietly, rocketApi, type Settings, storageApi, type StorageInfo, systemApi, toolsApi } from "../../lib/api";
import { barApi, BAR_TOOLS, DEFAULT_TOOLS, TOOL_LABEL, USER_TOOLS, type BarShortcut, type BarTool } from "../../lib/api/rocketbar";
import { checkCombo, comboFromEvent, effectiveKeys, FACTORY_KEYS, KEY_IDS, withKey, type KeyId } from "../../lib/barKeys";
import { exportPrefs, importPrefs, setPrefs, usePrefs } from "../../lib/prefs";
import { type BarThemeMode } from "../../lib/theme";
import { loadBarShortcuts, type BarHover } from "../../lib/barPrefs";
import { DataSafety } from "./DataSafety";
import { AutoBackup } from "./AutoBackup";
import { CompanyConfig } from "../../components/CompanyConfig";
import { showFirstStepsAgain } from "../../components/FirstSteps";
import { ModeCard } from "./About";
import { UserPanelCard } from "./UserPanelCard";
import { DataCare } from "./DataCare";
import { Row, selectClass, type SettingsProps } from "./shared";
import { setDemo } from "../../components/DemoMode";

/** Ajustes → Inicio y ventana: para quién es, qué pasa al abrir y cómo se comporta la ventana. */
export function StartWindow({ s, set }: SettingsProps) {
  const prefs = usePrefs();
  const toast = useToast();
  const pages = NAV.filter((n) => n.id !== "settings" && !DISABLED_PAGES.includes(n.id));
  return (
    <div className="space-y-4">
      <ModeCard />
      <UserPanelCard />
      <Card title="Al abrir AdminOps">
        <Row title="Página al abrir AdminOps" sub="La que se muestra al arrancar. De fábrica, el Panel.">
          <select
            value={prefs.startPage}
            onChange={(e) => setPrefs({ startPage: e.target.value as typeof prefs.startPage, startPageChosen: true })}
            className={selectClass}
          >
            <option value="last">La última que usé</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Diagnosticar al abrir AdminOps" sub="Analiza el equipo en segundo plano nada más abrir: al entrar en Diagnóstico ya está hecho o a medias.">
          <Toggle checked={prefs.diagnoseOnOpen} onChange={(v) => setPrefs({ diagnoseOnOpen: v })} />
        </Row>
        <Autostart />
        <TechOnOpen />
        <Row
          title="Volver a ver la bienvenida"
          sub="El asistente de la primera vez: elegir el modo (técnico o usuario), la página de inicio y lo básico de AdminOps. Las explicaciones de cada pantalla, que se pliegan tras la primera visita, también pueden volver a salir enteras. No borra nada de lo que ya tengas configurado."
        >
          <div className="flex flex-wrap gap-2">
            <Button kind="ghost" size="sm" onClick={openOnboarding}>
              <Sparkles size={13} /> Ver la bienvenida
            </Button>
            <Button
              kind="ghost"
              size="sm"
              onClick={() => {
                showFirstStepsAgain();
                toast("ok", "Primeros pasos vuelve a salir en el Panel.");
              }}
            >
              Ver «Primeros pasos»
            </Button>
            <Button
              kind="ghost"
              size="sm"
              onClick={() => {
                resetIntros();
                toast("ok", "Las explicaciones vuelven a salir enteras la próxima vez que abras AdminOps.");
              }}
            >
              Ver otra vez las explicaciones
            </Button>
          </div>
        </Row>
      </Card>
      <Card title="La ventana">
        <Row
          title="Al cerrar la ventana, minimizar"
          sub="La X deja AdminOps minimizada en vez de cerrarla, para no perder lo que tenías abierto: en la barra de tareas o, con el icono junto al reloj, escondida en él. Para cerrarla de verdad aparece el botón «Salir» en la barra de arriba."
        >
          <Toggle checked={s.closeMinimizes} onChange={(v) => set({ closeMinimizes: v })} />
        </Row>
        <Row
          title="Icono junto al reloj"
          sub="Un icono de AdminOps al lado del reloj de Windows. Clic para abrirla; clic derecho para un análisis rápido, una nota nueva, el mini monitor, los avisos o salir. Windows 11 lo deja al principio en los iconos ocultos (la flecha «^» junto al reloj): arrástralo de ahí a la barra para tenerlo siempre a la vista."
        >
          <Toggle checked={s.trayIcon} onChange={(v) => set({ trayIcon: v })} />
        </Row>
        {s.trayIcon && <TrayFixes s={s} set={set} />}
        <Row title="Actualización del Panel" sub="Cada cuánto se refrescan CPU, memoria, red y procesos. Menos frecuente = menos consumo.">
          <select value={prefs.refreshMs} onChange={(e) => setPrefs({ refreshMs: Number(e.target.value) })} className={selectClass}>
            <option value={1000}>Cada segundo</option>
            <option value={2000}>Cada 2 segundos</option>
            <option value={5000}>Cada 5 segundos</option>
          </select>
        </Row>
      </Card>
      {/* Todo lo de la barra de uso rápido en un sitio: modo, tamaño, despegue, arranque, herramientas y atajos. */}
      <Card title="La barra de uso rápido">
        <Row
          title="Cohete de «Optimizar ya»"
          sub="Una burbuja con un cohete que se puede mover a cualquier sitio. Al tocarla libera memoria, borra temporales de más de un día y vacía la caché DNS, sin cerrar nada de lo que estás usando. En el escritorio se queda siempre encima, también con AdminOps minimizada, y se esconde sola con una presentación o un vídeo a pantalla completa. Clic derecho en el cohete para cambiarlo de sitio u ocultarlo."
        >
          <select value={s.rocket ?? "desktop"} onChange={(e) => set({ rocket: e.target.value as "desktop" | "app" | "off" })} className={selectClass}>
            <option value="desktop">En el escritorio</option>
            <option value="app">Solo dentro de AdminOps</option>
            <option value="off">Oculto</option>
          </select>
        </Row>
        {(s.rocket ?? "desktop") !== "off" && (
          <>
            <Row title="Tamaño del cohete" sub="Pegado a un borde de la pantalla se queda medio escondido y casi transparente; sale entero al acercar el ratón.">
              <select value={s.rocketSize ?? "m"} onChange={(e) => set({ rocketSize: e.target.value as "s" | "m" | "l" })} className={selectClass}>
                <option value="s">Pequeño</option>
                <option value="m">Normal</option>
                <option value="l">Grande</option>
              </select>
            </Row>
            <Row title="Pegada al borde" sub="Con la barra escondida queda una tira fina en el borde; la barra sale al acercar el ratón, como la barra de tareas oculta.">
              <Toggle checked={!!s.rocketEdge} onChange={(v) => set({ rocketEdge: v })} />
            </Row>
            {(s.rocket ?? "desktop") === "desktop" && <RocketTheme v={s.rocketTheme ?? "auto"} set={(v) => set({ rocketTheme: v })} />}
            {(s.rocket ?? "desktop") === "desktop" && <RocketHover v={s.rocketHover ?? "auto"} set={(v) => set({ rocketHover: v })} />}
            {(s.rocket ?? "desktop") === "desktop" && <BarApartNote />}
            <Row
              title="Que despegue solo cuando haga falta"
              sub="Si la memoria pasa del 90 % durante dos minutos, o el equipo lleva un rato sin usarse con la memoria alta, el cohete optimiza solo y lo dice en la burbuja. Nunca con una presentación, un vídeo a pantalla completa o el micrófono en uso; como mucho una vez cada media hora."
            >
              <Toggle checked={!!s.rocketAuto} onChange={(v) => set({ rocketAuto: v })} />
            </Row>
            <Row title="Empezar el día ligero" sub="Una vez al día, al poco de encender el equipo (cuando Windows ya ha cargado lo suyo), el cohete optimiza solo y saluda con lo que liberó.">
              <Toggle checked={!!s.rocketMorning} onChange={(v) => set({ rocketMorning: v })} />
            </Row>
            <RocketKeep s={s} set={set} />
            {(s.rocket ?? "desktop") === "desktop" && <RocketStartup />}
            {(s.rocket ?? "desktop") === "desktop" && <UserBar />}
          </>
        )}
        <BarShortcuts s={s} set={set} />
      </Card>
      <Card title="Demostración">
        <Row title="Modo demostración" sub="Llena AdminOps con clientes, contactos e inventario de ejemplo, sin tocar los tuyos ni guardar nada. Para enseñarlo a un cliente o a un compañero, o para grabar vídeos.">
          <Toggle checked={prefs.demo} onChange={setDemo} />
        </Row>
      </Card>
    </div>
  );
}

/**
 * Atajos de la barra: sacarla y abrir la herramienta de cada puesto. Se cambian pulsando la combinación nueva; lo que
 * Windows no deja registrar (porque lo tiene otro programa) se dice en su fila. Se guardan en los ajustes y la barra los
 * registra de nuevo al guardar (rocketbar.rs).
 */
function BarShortcuts({ s, set }: SettingsProps) {
  const [capturing, setCapturing] = useState<KeyId | null>(null);
  const [warn, setWarn] = useState<{ id: KeyId; text: string } | null>(null);
  // Lo que dijo Windows: false = lo tiene otro programa.
  const [taken, setTaken] = useState<Record<string, boolean>>({});
  const keys = effectiveKeys(s.rocketKeys);
  const custom = Object.keys(s.rocketKeys ?? {}).length > 0;
  const tools = (s.rocketTools ?? DEFAULT_TOOLS).filter((t): t is BarTool => (BAR_TOOLS as readonly string[]).includes(t));
  const label = (id: KeyId) => (id === "bar" ? "Sacar o esconder la barra" : `Herramienta ${id}${tools[Number(id) - 1] ? ` · ${TOOL_LABEL[tools[Number(id) - 1]]}` : ""}`);
  // Tras guardar (los ajustes se guardan solos al momento), se le pregunta a la barra cómo quedó cada atajo.
  const saved = JSON.stringify(s.rocketKeys ?? {});
  useEffect(() => {
    let alive = true;
    const ask = () =>
      barApi.hotkeyStatus().then(
        (l) => alive && setTaken(Object.fromEntries(l.map((h) => [h.id, !h.ok]))),
        () => {},
      );
    const t = window.setTimeout(() => void ask(), 1400);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [saved]);
  // Mientras se captura, los atajos de la barra se sueltan (Windows se come una combinación que ya tiene registrada
  // AdminOps); se reactivan al terminar, cancelar o desmontar.
  const isCapturing = capturing !== null;
  useEffect(() => {
    if (!isCapturing) return;
    void barApi.hotkeysSuspend(true).catch(() => {});
    return () => {
      void barApi.hotkeysSuspend(false).catch(() => {});
    };
  }, [isCapturing]);
  const onKey = (id: KeyId, e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      setCapturing(null);
      setWarn(null);
      return;
    }
    const c = comboFromEvent(e.nativeEvent);
    if (!c) return; // solo modificadores: se espera la tecla
    if ("error" in c) {
      setWarn({ id, text: c.error });
      return;
    }
    const problem = c.text === FACTORY_KEYS[id] ? null : checkCombo(c.text);
    if (problem) {
      setWarn({ id, text: problem });
      return;
    }
    const other = KEY_IDS.find((k) => k !== id && keys[k] === c.text);
    if (other) {
      setWarn({ id, text: `${c.text} ya la tiene «${label(other)}».` });
      return;
    }
    setCapturing(null);
    setWarn(null);
    setTaken((t) => ({ ...t, [id]: false }));
    set({ rocketKeys: withKey(s.rocketKeys, id, c.text) });
  };
  return (
    <>
      <Row
        title="Atajos de la barra"
        sub="Sacan o esconden la barra y abren la herramienta de cada puesto desde cualquier programa. Pulsa un atajo y luego la combinación nueva; Esc cancela. Con el lápiz de la barra se eligen y ordenan tus herramientas; tocar dos veces una herramienta cierra su panel."
      >
        {custom && (
          <Button
            kind="ghost"
            size="sm"
            onClick={() => {
              setCapturing(null);
              setWarn(null);
              setTaken({});
              set({ rocketKeys: {} });
            }}
          >
            Restablecer
          </Button>
        )}
      </Row>
      <div className="mt-1 space-y-1">
        {KEY_IDS.map((id) => (
          <div key={id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
            <span className="min-w-0 flex-1 truncate text-dim">{label(id)}</span>
            <button
              type="button"
              autoFocus={capturing === id}
              aria-label={`${label(id)}: ${keys[id]}. Pulsa para cambiarlo`}
              onClick={() => {
                setCapturing(id);
                setWarn(null);
              }}
              onKeyDown={capturing === id ? (e) => onKey(id, e) : undefined}
              onBlur={() => capturing === id && setCapturing(null)}
              className={`min-w-[10.5rem] rounded-md border px-2 py-1 text-xs ${capturing === id ? "border-neon/60 text-neon" : "border-line text-ink hover:border-neon/40"}`}
            >
              {capturing === id ? "Pulsa la combinación…" : keys[id]}
            </button>
            {warn?.id === id && <span className="basis-full text-xs text-warn">{warn.text}</span>}
            {warn?.id !== id && taken[id] && <span className="basis-full text-xs text-bad">{keys[id]} ya la usa otro programa.</span>}
          </div>
        ))}
      </div>
    </>
  );
}

const TRAY_FIXES = [
  { id: "repair.print-queue", label: "Vaciar cola de impresión" },
  { id: "repair.network-renew", label: "Renovar la IP" },
  { id: "repair.explorer", label: "Reiniciar Explorador" },
  { id: "cleanup.user-temp", label: "Limpiar temporales" },
  { id: "cleanup.dns-cache", label: "Vaciar caché DNS" },
];

/** Arreglos rápidos del icono junto al reloj. */
function TrayFixes({ s, set }: SettingsProps) {
  // Sin configurar salen los cuatro de fábrica (igual que en la bandeja); una lista vacía es «ninguno».
  const defaults = TRAY_FIXES.slice(0, 4).map((f) => f.id);
  const effective = new Set(s.trayFixes ?? defaults);
  const toggle = (id: string) => {
    const current = new Set(effective);
    if (current.has(id)) current.delete(id);
    else current.add(id);
    set({ trayFixes: Array.from(current) });
  };
  return (
    <div className="mt-3 rounded-lg border border-line bg-panel-2 p-3">
      <p className="mb-2 text-sm text-ink">Arreglos rápidos en el menú del icono</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {TRAY_FIXES.map((f) => (
          <div key={f.id} className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={effective.has(f.id)}
                onChange={() => toggle(f.id)}
                className="accent-[var(--color-neon)]"
              />
              {f.label}
            </label>
            <ViewCommand id={f.id} icon />
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-dim">Los activados aparecen al hacer clic derecho en el icono junto al reloj. El modo auditoría los bloquea igual que en la app.</p>
    </div>
  );
}

/** Ajustes → Avisos: qué vigila AdminOps y cuándo avisa con una notificación de Windows. */
export function AlertSettings({ s, set }: SettingsProps) {
  return (
    <div className="space-y-4">
      <Card title="Errores de Windows">
        <Row
          title="Vigilar errores de Windows"
          sub="Mientras AdminOps está abierta, revisa el Visor de eventos y avisa (campana de arriba y notificación) de pantallazos, discos con fallos, programas que se cierran, falta de memoria o espacio…"
        >
          <Toggle checked={s.watchWindows} onChange={(v) => set({ watchWindows: v })} />
        </Row>
        <Row
          title="Notificaciones de Windows de los avisos"
          sub="Con AdminOps en segundo plano. A la campana llegan siempre todos; aquí se elige de cuáles salta además la notificación."
        >
          <select
            value={s.notifyAlerts}
            onChange={(e) => set({ notifyAlerts: e.target.value as typeof s.notifyAlerts })}
            disabled={!s.watchWindows}
            className={selectClass}
          >
            <option value="all">Todos</option>
            <option value="bad">Solo los graves</option>
            <option value="none">Ninguno</option>
          </select>
        </Row>
      </Card>
      <AlertRules />
      <Card title="Tareas de AdminOps">
        <Row title="Avisar al terminar tareas largas" sub="Notificación de Windows cuando una tarea de más de 20 s acaba con AdminOps en segundo plano.">
          <Toggle checked={s.notifyTasks} onChange={(v) => set({ notifyTasks: v })} />
        </Row>
      </Card>
    </div>
  );
}

/** Ajustes → Datos y copias: dónde están tus datos, sus copias y su limpieza. */
export function DataSettings({ s, set, portable, onImported }: SettingsProps & { portable: boolean; onImported: () => void }) {
  const toast = useToast();
  const doExport = async () => {
    try {
      const p = await configApi.export(exportPrefs());
      if (p) toast("ok", "Configuración exportada.");
    } catch (e) {
      toast("error", String(e));
    }
  };
  const doImport = async () => {
    try {
      const prefsIn = await configApi.import();
      if (prefsIn === null) return;
      importPrefs(prefsIn);
      onImported();
      window.dispatchEvent(new Event("adminops-lock"));
      toast("ok", "Configuración importada.");
    } catch (e) {
      toast("error", String(e));
    }
  };
  return (
    <div className="space-y-4">
      <WhereStored portable={portable} />
      <AutoBackup />
      <DataSafety />
      <DataCare s={s} set={set} part="data" />
      <Card title="Copia de la configuración">
        <p className="mb-3 text-sm text-dim">
          Guarda en un archivo tus ajustes (marca, precios, checklist, firma), los portales y las preferencias de la interfaz, para llevarlos a otro
          equipo o recuperarlos. No incluye contraseñas ni clientes.
        </p>
        <div className="flex gap-2">
          <Button kind="ghost" onClick={doExport}>
            <Download size={14} /> Exportar
          </Button>
          <Button kind="ghost" onClick={doImport}>
            <Upload size={14} /> Importar
          </Button>
        </div>
      </Card>
      <CompanyConfig />
    </div>
  );
}

/** Ajustes → Seguridad (junto al bloqueo): la red de seguridad antes de cambiar Windows. */
export function SystemChanges({ s, set }: SettingsProps) {
  return (
    <Card title="Cambios en el sistema">
      <Row
        title="Punto de restauración antes de cambiar el sistema"
        sub="Permite volver atrás con Restaurar sistema si algo sale mal. Crear uno tarda 1–2 minutos (como mucho uno cada 30 min)."
      >
        <select value={s.restorePoints} onChange={(e) => set({ restorePoints: e.target.value as Settings["restorePoints"] })} className={selectClass}>
          <option value="risky">Solo antes de cambios con riesgo</option>
          <option value="always">Antes de cualquier cambio</option>
          <option value="never">Nunca (no recomendado)</option>
        </select>
      </Row>
    </Card>
  );
}

/** Ajustes → Portales y red: el dominio que se propone al unir equipos. */
export function DomainCard({ s, set }: SettingsProps) {
  return (
    <Card title="Red y dominio">
      <Row title="Dominio habitual" sub="Se propone al unir equipos a un dominio, para no escribirlo cada vez.">
        <input value={s.defaultDomain} onChange={(e) => set({ defaultDomain: e.target.value })} placeholder="p. ej. empresa.local" className={`${inputClass} w-56`} />
      </Row>
    </Card>
  );
}

/** Qué se guarda una vez para todos los equipos y qué es de cada equipo. */
function WhereStored({ portable }: { portable: boolean }) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [asked, setAsked] = useState(false);
  const [browserOnUsb, setBrowserOnUsb] = useState<boolean | null>(null);
  const toast = useToast();
  useEffect(() => {
    storageApi.info().then(setInfo).catch(logQuietly("SettingsPage"));
  }, []);

  const travels = [
    "Tus ajustes, marca, precios, checklist y firma",
    "Clientes, contactos, agenda, seguimientos y casos",
    "Portales (Correo, Teams…) y sus cuentas guardadas para «Entrar solo», cifradas",
    "Accesos a routers y conexiones de acceso remoto (contraseñas cifradas)",
    "Apariencia, navegación, atajos y favoritos",
    "Informes PDF (todos juntos)",
  ];
  const perPc = [
    "La sesión iniciada en los portales (Correo, Teams…): Windows la cifra para cada equipo. Se entra una vez en cada PC y luego se mantiene (en el disco de ese PC, salvo que elijas el pendrive aquí abajo)",
    "Diario de cambios y «Deshacer» (solo sirven en ese equipo)",
    "Diagnósticos y su comparación",
    "Avisos de Windows y línea de tiempo",
    "Sesión de servicio en curso",
    "Pruebas de velocidad, registro técnico y tamaño de la ventana",
  ];

  const makePortable = async () => {
    try {
      await storageApi.makePortable();
      setAsked(true);
      toast("ok", "Listo. Cierra AdminOps y vuelve a abrirlo: traerá tus datos a la carpeta del programa.");
    } catch (e) {
      toast("error", String(e));
    }
  };

  const reason =
    info?.reason === "removable"
      ? `AdminOps está en un pendrive (${info.drive}): todo se guarda en la carpeta del programa, AdminOps-data.`
      : info?.reason === "marker"
        ? `Todo se guarda en la carpeta del programa (${info?.drive}), en AdminOps-data.`
        : "Instalada en este equipo: los datos están en este equipo.";

  return (
    <Card title={portable ? "Tus datos viajan con AdminOps" : "Dónde se guardan tus datos"}>
      <p className="mb-2 text-sm text-dim">{reason}</p>
      {portable && (
        <Explain short="Para actualizar, vuelve a pasar el instalador sobre la misma carpeta." className="mb-3">
          Los datos no se tocan (el instalador solo cambia los archivos del programa). Lo tuyo se configura una vez y te acompaña; lo de cada equipo se separa por su nombre.
        </Explain>
      )}
      {portable && info && (
        <div className="mb-3 rounded-lg border border-line bg-panel-2 p-3">
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={browserOnUsb ?? info.browserOnUsb}
              onChange={(e) => {
                const on = e.target.checked;
                storageApi
                  .setBrowserOnUsb(on)
                  .then(() => {
                    setBrowserOnUsb(on);
                    toast("ok", "Se aplicará al volver a abrir AdminOps.");
                  })
                  .catch((err) => toast("error", String(err)));
              }}
              className="mt-1 accent-[var(--color-neon)]"
            />
            <span>
              Guardar también el navegador interno en el pendrive
              <span className="block text-xs text-dim">
                No deja nada de Correo ni Teams en el disco del equipo (para equipos de clientes), pero en un pendrive van mucho más lentos: páginas en
                blanco y un arranque de varios segundos más. Desactivado, cada equipo guarda su sesión en su propio disco, que es donde de todas formas vale.
              </span>
            </span>
          </label>
        </div>
      )}
      {info?.migrated && (
        <p className="mb-3 flex items-start gap-1.5 text-xs text-ok">
          <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
          Datos traídos del equipo {info.migrated.fromHost} el {new Date(info.migrated.at * 1000).toLocaleDateString("es")}: {info.migrated.files} archivos
          {info.migrated.secrets > 0 && `, ${info.migrated.secrets} contraseñas cifradas de nuevo para el pendrive`}
          {info.migrated.browser && ", y la sesión de los portales de ese equipo"}.
        </p>
      )}
      {!portable && info && (
        <div className="mb-3 rounded-lg border border-line bg-panel-2 p-3">
          <Explain short="Si llevas AdminOps en un pendrive (instalado en él o el portable), tus datos van con él.">
            Instálalo en el pendrive y lo detecta solo. Para usar la carpeta del programa en cualquier otra unidad (un disco externo), actívalo aquí: al volver a abrir AdminOps se traen tus datos de este equipo y las contraseñas se cifran con la clave de esa carpeta.
          </Explain>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button kind="ghost" onClick={() => void makePortable()} disabled={!info.canSwitch || asked}>
              <HardDrive size={14} /> Guardar todo en la carpeta del programa
            </Button>
            {!info.canSwitch && <span className="text-[11px] text-mute">La carpeta del programa no se puede escribir (Archivos de programa): abre AdminOps como administrador.</span>}
            {asked && <span className="text-[11px] text-ok">Se aplicará al volver a abrir AdminOps.</span>}
          </div>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="mb-1.5 text-xs font-medium text-ok">{portable ? "Viaja contigo (igual en todos)" : "Tuyo (viaja si guardas en la carpeta del programa)"}</p>
          <ul className="space-y-1 text-xs text-dim">
            {travels.map((t) => (
              <li key={t}>· {t}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-neon">Propio de cada equipo</p>
          <ul className="space-y-1 text-xs text-dim">
            {perPc.map((t) => (
              <li key={t}>· {t}</li>
            ))}
          </ul>
        </div>
      </div>
      {portable && (
        <Explain short="Las contraseñas guardadas van cifradas con una clave de la propia carpeta." className="mt-3">
          Funcionan en cualquier equipo, pero quien se lleve el pendrive entero podría leerlas. Activa el bloqueo con PIN en Seguridad y haz de vez en cuando una copia cifrada (aquí abajo): si pierdes el pendrive, lo pierdes todo.
        </Explain>
      )}
    </Card>
  );
}

/** «Abrir en modo técnico en este equipo»: se guarda en la carpeta de este equipo (en portable, la del equipo dentro
 * del USB), no en los ajustes que viajan en el USB. */
function TechOnOpen() {
  const [on, setOn] = useState<boolean | null>(null);
  const toast = useToast();
  useEffect(() => {
    api
      .techOnOpen()
      .then((t) => setOn(t.on))
      .catch(() => setOn(false));
  }, []);
  const toggle = async (v: boolean) => {
    try {
      await api.setTechOnOpen(v);
      setOn(v);
    } catch (e) {
      toast("error", String(e));
    }
  };
  return (
    <Row
      title="Abrir en modo técnico en este equipo"
      sub="Para tu propio PC: AdminOps pide el administrador nada más abrirse, sin pasar por «Modo usuario». Solo en este equipo (y con esta cuenta): en los PC de los usuarios, también con el portable, sigue abriendo en modo usuario."
    >
      <Toggle checked={!!on} disabled={on === null} onChange={(v) => toggle(v)} />
    </Row>
  );
}

function Autostart() {
  const [on, setOn] = useState<boolean | null>(null);
  const toast = useToast();
  useEffect(() => {
    appcareApi
      .autostart()
      .then(setOn)
      .catch(() => setOn(false));
  }, []);
  const toggle = async (v: boolean) => {
    try {
      await appcareApi.setAutostart(v);
      setOn(v);
      toast(
        "ok",
        v
          ? "AdminOps se abrirá minimizada al iniciar sesión."
          : "AdminOps ya no se abre al iniciar sesión.",
      );
    } catch (e) {
      toast("error", String(e));
    }
  };
  return (
    <Row
      title="Abrir AdminOps al iniciar Windows"
      sub="Minimizada en la barra de tareas, sin pedir permiso de administrador cada vez. En modo portable, si mueves la carpeta, vuelve a activarlo."
    >
      <Toggle checked={!!on} disabled={on === null} onChange={(v) => toggle(v)} />
    </Row>
  );
}

/** Lo que se muestra de un ejecutable: «Contabilidad.exe» → «Contabilidad». */
function exeLabel(exe: string): string {
  return exe.replace(/\.exe$/i, "");
}

/** Programas del sistema que nunca hace falta añadir (el cohete ya no los toca) o que no son de nadie. */
const NOT_OFFERED = new Set(["system", "idle", "registry", "memory compression", "smss.exe", "csrss.exe", "wininit.exe", "winlogon.exe", "lsass.exe", "dwm.exe", "audiodg.exe", "services.exe", "svchost.exe", "msmpeng.exe", "conhost.exe", "fontdrvhost.exe"]);

/**
 * «No tocar nunca»: los programas a los que «Optimizar rápido» no les quita memoria (el de contabilidad, el de la
 * caja…). Se añaden de los que están abiertos ahora o escribiendo su .exe.
 */
function RocketKeep({ s, set }: SettingsProps) {
  const keep = s.rocketKeep ?? [];
  const [open, setOpen] = useState<string[] | null>(null);
  const [typed, setTyped] = useState("");
  const has = (exe: string) => keep.some((k) => k.toLowerCase() === exe.toLowerCase());
  const add = (exe: string) => {
    const t = exe.trim();
    if (!t) return;
    // Con el .exe ya puesto antes de comparar: «caja» y «caja.exe» son el mismo.
    const e = /\.exe$/i.test(t) ? t : `${t}.exe`;
    // Si ya está, solo se vacía el campo: el chip ya se ve arriba.
    if (!has(e)) set({ rocketKeep: [...keep, e] });
    setTyped("");
  };
  const loadOpen = () =>
    toolsApi
      .processes()
      .then((ps) => {
        const names = new Map<string, string>();
        for (const p of ps) if (p.name && !NOT_OFFERED.has(p.name.toLowerCase()) && /\.exe$/i.test(p.name)) names.set(p.name.toLowerCase(), p.name);
        setOpen([...names.values()].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" })));
      })
      .catch(() => setOpen([]));
  return (
    <Row
      title="No tocar nunca"
      sub="«Optimizar rápido» no les quita memoria a estos programas (el de contabilidad, el de la caja, uno con una sesión abierta que no debe cortarse). El resultado dice cuáles respetó."
    >
      <div className="flex max-w-md flex-col items-end gap-2">
        {keep.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {keep.map((k) => (
              <span key={k} className="flex items-center gap-1 rounded-full border border-ok/40 bg-ok/10 px-2 py-0.5 text-xs text-ink">
                {exeLabel(k)}
                <button onClick={() => set({ rocketKeep: keep.filter((x) => x !== k) })} className="text-mute hover:text-bad" aria-label={`Quitar ${exeLabel(k)} de «No tocar nunca»`} title="Quitar">
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <select
            value=""
            onFocus={() => open === null && void loadOpen()}
            onMouseDown={() => open === null && void loadOpen()}
            onChange={(e) => add(e.target.value)}
            className={selectClass}
            aria-label="Añadir un programa abierto"
          >
            <option value="">{open === null ? "Añadir un programa abierto…" : open.length ? "Añadir un programa abierto…" : "No se pudieron leer los programas"}</option>
            {(open ?? []).filter((n) => !has(n)).map((n) => (
              <option key={n} value={n}>
                {exeLabel(n)}
              </option>
            ))}
          </select>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add(typed)}
            placeholder="o escribe Programa.exe"
            className={`${inputClass} w-40`}
            aria-label="Nombre del programa (.exe)"
          />
        </div>
      </div>
    </Row>
  );
}

/**
 * La barra de los usuarios de este equipo que no son administradores: el técnico elige sus herramientas (la misma para
 * todos, en ProgramData). Lo que cada usuario personalice con su lápiz manda sobre esto.
 */
function UserBar() {
  const [list, setList] = useState<BarTool[] | null>(null);
  const [custom, setCustom] = useState(false);
  // Es la de todos los usuarios del equipo: solo se cambia en modo técnico.
  const [tech, setTech] = useState(false);
  // M5: los accesos que lleva su barra (los pone el técnico) y los del técnico, para pasárselos.
  const [theirs, setTheirs] = useState<BarShortcut[]>([]);
  const [mine, setMine] = useState<BarShortcut[]>([]);
  const toast = useToast();
  useEffect(() => {
    api.isAdmin().then(setTech, () => setTech(false));
    barApi.userShortcuts().then(setTheirs, () => setTheirs([]));
    loadBarShortcuts(true).then(setMine, () => setMine([]));
    barApi.profile().then(
      (p) => {
        const known = (p.userTools ?? []).filter((t): t is BarTool => (BAR_TOOLS as readonly string[]).includes(t));
        setCustom(known.length > 0);
        setList(known.length ? known : [...USER_TOOLS]);
      },
      () => setList([...USER_TOOLS]),
    );
  }, []);
  const save = (next: BarTool[] | null) =>
    barApi.setUserTools(next).then(
      () => {
        setCustom(!!next);
        setList(next ?? [...USER_TOOLS]);
        toast("ok", next ? "Barra de los usuarios guardada." : "Barra de los usuarios: la de fábrica.");
      },
      (e) => toast("error", String(e)),
    );
  const saveShortcuts = (next: BarShortcut[] | null) =>
    barApi.setUserShortcuts(next).then(
      () => {
        setTheirs(next ?? []);
        toast("ok", next ? `Su barra lleva ahora tus ${next.length === 1 ? "acceso" : `${next.length} accesos`}.` : "Accesos quitados de la barra de los usuarios.");
      },
      (e) => toast("error", String(e)),
    );
  if (!list) return null;
  // En el orden de la barra: las marcadas primero, como quedarán.
  const toggle = (t: BarTool, on: boolean) => {
    const next = on ? [...list, t] : list.filter((x) => x !== t);
    if (next.length) void save(BAR_TOOLS.filter((x) => next.includes(x)));
  };
  return (
    <Row title="La barra de los usuarios de este equipo" sub={`Lo que lleva la barra de quien no es administrador${custom ? "" : " (ahora, la de fábrica)"}. Para todos los usuarios de este equipo; si alguno la personaliza con su lápiz, manda la suya.${tech ? "" : " Se cambia en modo técnico."}`}>
      <div className="flex max-w-md flex-wrap justify-end gap-1.5">
        {BAR_TOOLS.map((t) => (
          <label key={t} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${list.includes(t) ? "border-neon/50 text-ink" : "border-line-2 text-mute"}`}>
            <input type="checkbox" className="accent-[#5b8def]" checked={list.includes(t)} disabled={!tech} onChange={(e) => toggle(t, e.target.checked)} />
            {TOOL_LABEL[t]}
          </label>
        ))}
        {custom && tech && (
          <button type="button" className="text-xs text-mute underline-offset-2 hover:text-ink hover:underline" onClick={() => void save(null)}>
            Volver a la de fábrica
          </button>
        )}
        {/* M5: sus accesos (programas, carpetas, webs) son los que el técnico tiene en su propia barra. */}
        <div className="flex w-full flex-wrap items-center justify-end gap-2 pt-1 text-xs text-mute">
          <span>{theirs.length ? `Accesos en su barra: ${theirs.map((x) => x.name).join(", ")}` : "Sin accesos propios en su barra."}</span>
          {tech && mine.length > 0 && (
            <button type="button" className="rounded-md border border-line-2 px-2 py-1 text-ink hover:border-neon/50" onClick={() => void saveShortcuts(mine)}>
              {theirs.length ? "Cambiarlos por los míos" : `Ponerles mis accesos (${mine.length})`}
            </button>
          )}
          {tech && theirs.length > 0 && (
            <button type="button" className="underline-offset-2 hover:text-ink hover:underline" onClick={() => void saveShortcuts(null)}>
              Quitar
            </button>
          )}
          {tech && !mine.length && !theirs.length && <span>Para ponérselos, añádelos primero a tu barra (suelta un programa o una carpeta sobre el lápiz).</span>}
        </div>
      </div>
    </Row>
  );
}

/**
 * Modo técnico en la versión portable o con la cuenta de otro: la barra que se ve no es de esta AdminOps (va aparte,
 * sin elevar, con los ajustes de la sesión del usuario o de la copia local). Lo de la barra que se cambia aquí
 * (tema, ratón, atajos) no le llega: se dice, en vez de dejar que parezca que no funciona.
 */
function BarApartNote() {
  const [why, setWhy] = useState<"portable" | "other" | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const tech = await api.isAdmin().catch(() => false);
      if (!tech) return;
      const info = await appApi.info().catch(() => null);
      if (info?.portable) {
        if (alive) setWhy("portable");
        return;
      }
      const t = await systemApi.targetUser().catch(() => null);
      if (t?.redirected && alive) setWhy("other");
    })();
    return () => {
      alive = false;
    };
  }, []);
  if (!why) return null;
  return (
    <div className="mx-1 my-1 rounded-md border border-line-2 bg-panel-2 px-3 py-2 text-xs text-mute">
      {why === "portable"
        ? "En modo técnico, la barra que ves corre aparte desde una copia en este equipo y usa los ajustes guardados en él, no los de la memoria USB: el tema, el ratón y los atajos de la barra que cambies aquí no le llegan."
        : "Estás en modo técnico con otra cuenta: la barra que ves es la del usuario de la sesión, con sus ajustes. El tema, el ratón y los atajos de la barra que cambies aquí no le llegan. Se cambian abriendo AdminOps en modo usuario."}
    </div>
  );
}

/** M2: cuánto hay que dejar el ratón en la pestaña para que salga la barra (o solo con clic). */
function RocketHover({ v, set }: { v: BarHover; set: (v: BarHover) => void }) {
  return (
    <Row title="Sacarla con el ratón" sub="Escondida, basta con llevar el ratón al borde de la pantalla, sobre la pestaña, y esperar un momento. El clic y Ctrl+Alt+T siguen funcionando.">
      <select
        value={v}
        onChange={(e) => set(e.target.value as BarHover)}
        className={selectClass}
      >
        <option value="auto">Normal</option>
        <option value="fast">Al momento</option>
        <option value="slow">Esperando un poco más</option>
        <option value="click">Solo con clic</option>
      </select>
    </Row>
  );
}

/** El tema de la barra del escritorio: el de Windows (de fábrica) o uno fijo, aparte del de AdminOps. */
function RocketTheme({ v, set }: { v: BarThemeMode; set: (v: BarThemeMode) => void }) {
  return (
    <Row title="Tema de la barra" sub="Clara u oscura como Windows, aunque AdminOps lleve otro tema. Se puede fijar aquí.">
      <select
        value={v}
        onChange={(e) => set(e.target.value as BarThemeMode)}
        className={selectClass}
      >
        <option value="auto">Como Windows</option>
        <option value="dark">Oscura</option>
        <option value="light">Clara</option>
      </select>
    </Row>
  );
}

/** «La barra arranca con Windows»: AdminOps Barra (o este AdminOps con `--rocket`) al iniciar sesión, para esta cuenta. */
function RocketStartup() {
  const [on, setOn] = useState<boolean | null>(null);
  const toast = useToast();
  useEffect(() => {
    rocketApi.startupEnabled().then(setOn, () => setOn(false));
  }, []);
  return (
    <Row
      title="La barra arranca con Windows"
      sub="Al iniciar sesión aparece la barra de uso rápido, aunque no abras AdminOps. El instalador la deja puesta para todas las cuentas del equipo, por varios caminos a la vez por si el antivirus bloquea alguno. Apagarla aquí es solo para esta cuenta («No arrancar conmigo»). Al cerrar AdminOps, la barra se queda siempre."
    >
      <Toggle
        checked={!!on}
        disabled={on === null}
        onChange={(v) =>
          rocketApi.setStartup(v).then(
            () => {
              setOn(v);
              toast("ok", v ? "La barra arrancará con Windows en esta cuenta." : "La barra ya no arranca con Windows en esta cuenta.");
            },
            (e) => toast("error", String(e)),
          )
        }
      />
    </Row>
  );
}
