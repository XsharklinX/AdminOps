import { useEffect, useState } from "react";
import { invoke } from "../lib/api/core";
import { energyState } from "../lib/api/rocketbar";
import { Notice } from "./ui";

/**
 * «La cámara la está usando otra aplicación»: cuál. Lo dice Windows (ConsentStore, ver inuse.rs). Se vuelve a mirar cada
 * 5 s mientras la tarjeta está a la vista (el triple con el equipo a batería; con la ventana escondida o la pantalla
 * apagada no se mira); si nadie la usa, no enseña nada.
 */
export function InUseNotice({ kind }: { kind: "webcam" | "microphone" }) {
  const [apps, setApps] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const look = () =>
      invoke<{ apps: string[] }>("device_in_use", { kind })
        .then((r) => alive && setApps(r.apps))
        .catch(() => {});
    const lap = async () => {
      const e = await energyState().catch(() => ({ battery: false, resting: false, factor: 1 }));
      if (!alive) return;
      if (!e.resting && document.visibilityState === "visible") await look();
      if (alive) timer = window.setTimeout(() => void lap(), 5000 * Math.max(1, e.factor));
    };
    void lap();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [kind]);
  if (!apps.length) return null;
  const cam = kind === "webcam";
  return (
    <Notice tone="warn" className="mb-3">
      Ahora mismo {cam ? "la cámara la" : "el micrófono lo"} está usando <b>{apps.join(", ")}</b>. Si otro programa (Teams, Zoom) dice que está {cam ? "ocupada" : "ocupado"}, cierra ese primero (Procesos lo cierra si no responde).
    </Notice>
  );
}
