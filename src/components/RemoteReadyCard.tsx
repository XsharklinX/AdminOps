// Acceso remoto → «Dejar este equipo listo»: un botón que activa lo necesario para que el técnico lo administre desde
// otro equipo de la oficina (Remoto › Equipos de la red), sin instalar nada más. Enseña qué está activado, solo abre el
// cortafuegos a la red de la oficina y guarda cómo estaba antes para «Volver a como estaba» (`remoteready.rs`).
import { Check, Loader2, MonitorCog, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { invoke } from "../lib/api";
import { useToast } from "./feedback";
import { Button, Card, Loading } from "./ui";

export interface ReadyStatus {
  winrm: boolean;
  firewall: boolean;
  rdp: boolean;
  rdpSupported: boolean;
  publicNetwork: boolean;
  canRevert: boolean;
}

export const readyApi = {
  status: () => invoke<ReadyStatus>("remote_ready_status"),
  apply: () => invoke<ReadyStatus>("remote_ready_apply"),
  revert: () => invoke<ReadyStatus>("remote_ready_revert"),
};

/** Está todo lo que hace falta (el Escritorio remoto solo cuenta donde Windows lo permite). */
export const isReady = (s: ReadyStatus) => s.winrm && s.firewall && (s.rdp || !s.rdpSupported);

export function RemoteReadyCard({ isAdmin, host, onChanged }: { isAdmin: boolean; host: string; onChanged?: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<ReadyStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"apply" | "revert" | null>(null);
  const load = useCallback(() => {
    readyApi.status().then(
      (s) => {
        setStatus(s);
        setError("");
      },
      (e) => setError(String(e)),
    );
  }, []);
  useEffect(load, [load]);

  const run = async (what: "apply" | "revert") => {
    setBusy(what);
    try {
      const s = await (what === "apply" ? readyApi.apply() : readyApi.revert());
      setStatus(s);
      toast("ok", what === "apply" ? "Este equipo ya se puede administrar desde la red de la oficina." : "La administración a distancia vuelve a estar como antes.");
      onChanged?.();
    } catch (e) {
      toast("error", String(e));
      load();
    } finally {
      setBusy(null);
    }
  };

  const rows: [string, boolean, string, string][] = status
    ? [
        ["Administración remota de Windows", status.winrm, "activada", "apagada"],
        ["Cortafuegos", status.firewall, "abierto solo para la red de la oficina", "cerrado para la administración remota"],
        ["Escritorio remoto", status.rdp, "activado", status.rdpSupported ? "desactivado" : "Windows Home no puede recibirlo"],
      ]
    : [];
  const ready = status ? isReady(status) : false;
  return (
    <Card title="Dejar este equipo listo" icon={<MonitorCog size={14} />}>
      {!status ? (
        error ? (
          <p className="text-sm text-warn">No se pudo leer cómo está: {error}</p>
        ) : (
          <Loading />
        )
      ) : (
        <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            <p className="text-sm text-dim">
              Para que tu equipo de soporte administre {host ? <span className="font-mono text-ink">{host}</span> : "este equipo"} a distancia desde <span className="text-ink">Remoto › Equipos de la red</span>: verlo, limpiarlo, reiniciarlo y conectarse. Se hace una vez.
            </p>
            <ul className="space-y-1">
              {rows.map(([label, on, yes, no]) => (
                <li key={label} className="flex items-center gap-2 text-sm">
                  {on ? <Check size={14} className="shrink-0 text-ok" /> : <X size={14} className="shrink-0 text-mute" />}
                  <span className="text-ink">{label}</span>
                  <span className={`text-xs ${on ? "text-ok" : "text-mute"}`}>{on ? yes : no}</span>
                </li>
              ))}
            </ul>
            {status.publicNetwork && (
              <p className="flex items-start gap-2 text-xs text-warn">
                <TriangleAlert size={13} className="mt-0.5 shrink-0" /> Windows tiene esta red marcada como pública y no dejará entrar aunque esté todo activado. Márcala como privada en Configuración › Red e Internet.
              </p>
            )}
            <p className="text-[11px] leading-relaxed text-mute">
              Solo se abre a los equipos de la misma red, nunca a internet. Sin dominio, quien administre necesita en este equipo una cuenta de administrador con el mismo usuario y la misma contraseña que usa en el suyo.
              {!isAdmin && " Hace falta modo técnico (administrador)."}
            </p>
          </div>
          <div className="flex flex-col items-stretch gap-2 @3xl:w-56">
            <Button onClick={() => void run("apply")} disabled={!isAdmin || busy !== null || ready}>
              {busy === "apply" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {ready ? "Ya está listo" : "Dejar este equipo listo"}
            </Button>
            {status.canRevert && (
              <Button kind="ghost" onClick={() => void run("revert")} disabled={!isAdmin || busy !== null}>
                {busy === "revert" ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Volver a como estaba
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
