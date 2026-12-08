// Ajustes → Acerca de.
import { BadgeCheck, BookOpen, Bug, ClipboardCopy, Scale, Sparkles, Trash2, UserRound, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import logo from "../../assets/logo.svg";
import { useConfirm, useToast } from "../../components/feedback";
import { Button, Card, Explain, inputClass, Modal } from "../../components/ui";
import { api, appApi, type AppInfo, errorLogApi, type ErrorGroup, lockApi, type LockStatus, logQuietly } from "../../lib/api";
import { type AppMode, usePrefs } from "../../lib/prefs";
import { openHelp } from "../../lib/help";
import { ago } from "../../lib/format";
import { EmptyLine, smallBtn } from "../../components/ui";

export function About({ appInfo }: { appInfo: AppInfo | null }) {
  const toast = useToast();
  return (
    <Card title="Acerca de" icon={<BadgeCheck size={14} />}>
      <div className="flex items-center gap-3">
        <img src={logo} alt="" className="size-12" />
        <div>
          <div className="font-semibold">AdminOps v{appInfo?.version}</div>
          <div className="text-sm text-dim">
            by <span className="font-semibold text-neon">David Bonilla</span>
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        {(
          [
            ["data", "Carpeta de datos"],
            ["reports", "Carpeta de informes"],
            ["logs", "Registros"],
          ] as const
        ).map(([kind, label]) => (
          <button
            key={kind}
            onClick={() =>
              appApi.openFolder(kind).catch((e) => toast("error", String(e)))
            }
            className="rounded-md border border-line-2 px-2.5 py-1 text-dim hover:border-neon/40 hover:text-neon"
          >
            {label} →
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line/60 pt-4 lg:grid-cols-4">
        {(
          [
            ["guide", "Guía y glosario", BookOpen],
            ["news", "Novedades", Sparkles],
            ["terms", "Términos de uso", Scale],
            ["report", "Reportar un problema", Bug],
          ] as const
        ).map(([tab, label, Icon]) => (
          <button
            key={tab}
            onClick={() => openHelp(tab)}
            className="flex items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-left text-[13px] text-dim transition-colors hover:border-neon/40 hover:text-ink"
          >
            <Icon size={15} strokeWidth={1.7} className="shrink-0 text-neon" /> {label}
          </button>
        ))}
      </div>
      <div className="mt-4 border-t border-line/60 pt-3">
        <Button
          kind="ghost"
          onClick={() =>
            appApi
              .supportPackage()
              .then(() =>
                toast("ok", "Paquete de soporte creado: se abrió su carpeta."),
              )
              .catch((e) => toast("error", String(e)))
          }
        >
          Crear paquete de soporte
        </Button>
        <Explain short="Un .zip con el registro de actividad, el último diagnóstico y la versión." className="mt-1.5">
          «Reportar un problema» lo prepara y lo adjunta al correo por ti. Puede contener el nombre del equipo y del usuario: revísalo antes de compartirlo.
        </Explain>
      </div>
      <div className="mt-4 border-t border-line/60 pt-3 text-xs text-dim">
        <div className="mb-1 font-medium text-ink">Atajos de AdminOps</div>
        <div className="grid grid-cols-2 gap-1">
          <span>Ctrl + K · buscar o ejecutar</span>
          <span>Ctrl + , · Ajustes</span>
          <span>Ctrl + L · bloquear (si hay PIN)</span>
          <span>Alt + ← / → · página anterior / siguiente</span>
        </div>
      </div>
    </Card>
  );
}

/**
 * En qué modo está AdminOps: el mismo que dice el botón de la cabecera. El técnico va con permisos de
 * administrador y el de usuario sin ellos, así que cambiar de uno a otro reinicia AdminOps. Volver al modo
 * técnico pide además el PIN de AdminOps, si lo hay.
 */
export function ModeCard() {
  const prefs = usePrefs();
  const [lock, setLock] = useState<LockStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    lockApi
      .status()
      .then(setLock)
      .catch(logQuietly("SettingsPage"));
  }, []);

  const { confirm, dialog } = useConfirm();

  const apply = async (mode: AppMode) => {
    const ok = await confirm(
      mode === "admin"
        ? { title: "Pasar a modo técnico", body: "AdminOps se reinicia con permisos de administrador (Windows pide la contraseña de un administrador). Lo que esté en marcha se corta.", confirmLabel: "Pasar a modo técnico" }
        : { title: "Volver a modo usuario", body: "AdminOps se reinicia sin permisos de administrador. Lo que esté en marcha se corta.", confirmLabel: "Volver a modo usuario" },
    );
    if (!ok) return;
    try {
      await (mode === "admin" ? api.relaunchAsAdmin() : api.relaunchAsUser());
    } catch (e) {
      toast("error", String(e));
    }
  };

  const choose = (mode: AppMode) => {
    if (mode === prefs.mode) return;
    // Con PIN puesto no se pide aquí: AdminOps lo pide al abrirse, también al volver en modo técnico.
    void apply(mode);
  };

  const unlock = async () => {
    try {
      if (await lockApi.verify(secret)) {
        setAsking(false);
        void apply("admin");
      } else setError("No coincide.");
    } catch (e) {
      setError(String(e));
    }
  };

  const card = (id: AppMode, title: string, sub: string) => (
    <button
      key={id}
      onClick={() => choose(id)}
      className={`flex-1 rounded-lg border px-3 py-2.5 text-left transition-colors ${
        prefs.mode === id
          ? "border-neon/60 bg-neon/10"
          : "border-line hover:border-line-2"
      }`}
    >
      <div
        className={`flex items-center gap-2 text-sm font-medium ${prefs.mode === id ? "text-neon" : "text-ink"}`}
      >
        {id === "admin" ? <Wrench size={14} /> : <UserRound size={14} />}
        {title}
      </div>
      <div className="text-[11px] text-mute">{sub}</div>
    </button>
  );

  return (
    <Card title="Para quién es AdminOps en este equipo">
      <div className="flex flex-wrap gap-2">
        {card(
          "admin",
          "Modo técnico",
          "AdminOps completo: diagnóstico, ajustes, usuarios, clientes e informes.",
        )}
        {card(
          "user",
          "Modo usuario",
          "Solo ver cómo está el equipo, resolver lo típico y dar acceso remoto.",
        )}
      </div>
      <p className="mt-3 text-[11px] text-mute">
        {prefs.mode === "user"
          ? "En modo usuario no se ven tus clientes, contactos ni correo, ni lo que puede romper el equipo."
          : "Si dejas AdminOps a la persona que usa el equipo, vuelve a modo usuario."}{" "}
        Es el mismo modo que dice el botón de la cabecera: el técnico va con permisos de administrador (Windows los pide) y el de usuario sin ellos, así que
        cambiar reinicia AdminOps
        {lock?.enabled ? ". Con el PIN puesto, AdminOps lo pide al volver a abrirse." : "."}
      </p>
      {dialog}

      {asking && (
        <Modal
          title="Volver al modo técnico"
          onClose={() => setAsking(false)}
          footer={
            <>
              {error && <p className="mr-auto text-xs text-bad">{error}</p>}
              <Button kind="ghost" onClick={() => setAsking(false)}>
                Cancelar
              </Button>
              <Button onClick={unlock} disabled={!secret}>
                Continuar
              </Button>
            </>
          }
        >
          <label className="block">
            <span className="mb-1 block text-xs text-dim">
              {lock?.kind === "pin"
                ? "PIN de AdminOps"
                : "Contraseña de AdminOps"}
            </span>
            <input
              autoFocus
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && secret && unlock()}
              className={inputClass}
            />
          </label>
        </Modal>
      )}
    </Card>
  );
}

/** Errores de la propia AdminOps: lo que falló dentro de la app, agrupado y sin datos personales. */
export function ErrorLogCard() {
  const toast = useToast();
  const [groups, setGroups] = useState<ErrorGroup[] | null>(null);
  const load = () => errorLogApi.list().then(setGroups, (e) => toast("error", String(e)));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(await errorLogApi.report());
      toast("ok", "Informe copiado, sin rutas ni nombres de usuario. Pégalo en un aviso de fallo.");
    } catch (e) {
      toast("error", String(e));
    }
  };
  const clear = async () => {
    await errorLogApi.clear().catch((e) => toast("error", String(e)));
    void load();
  };
  return (
    <Card
      title="Errores de AdminOps"
      icon={<Bug size={14} />}
      right={
        <span className="flex items-center gap-2">
          <button className={smallBtn} onClick={() => void copy()} disabled={!groups?.length}>
            <ClipboardCopy size={12} /> Copiar informe
          </button>
          <button className={smallBtn} onClick={() => void clear()} disabled={!groups?.length}>
            <Trash2 size={12} /> Vaciar
          </button>
        </span>
      }
    >
      <p className="mb-3 text-xs text-dim">Lo que ha fallado dentro de AdminOps (una pantalla que no se pintó, una orden que reventó), agrupado. Se guarda solo en este equipo y nada se envía: el informe se copia para pegarlo tú donde quieras.</p>
      {groups === null ? null : groups.length === 0 ? (
        <EmptyLine>Ningún error anotado. Si algo falla dentro de AdminOps, aparecerá aquí.</EmptyLine>
      ) : (
        <ul className="divide-y divide-line/60 rounded-lg border border-line">
          {groups.slice(0, 15).map((g) => (
            <li key={`${g.source}|${g.place}|${g.message}`} className="flex items-start gap-3 px-3 py-2">
              <span className={`mt-0.5 shrink-0 rounded px-1.5 py-px font-mono text-[11px] ${g.count >= 5 ? "bg-bad/15 text-bad" : "bg-warn/15 text-warn"}`} title="Veces que ha pasado">
                ×{g.count}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink" title={g.message}>
                  {g.message}
                </span>
                <span className="block truncate text-xs text-mute">
                  {g.source === "orden" ? "Orden" : g.source === "cierre" ? "Cierre de golpe" : "Pantalla"} · {g.place} · última {ago(g.last)} · v{g.version}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
