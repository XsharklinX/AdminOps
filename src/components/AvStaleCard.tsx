// El antivirus caducó y Defender está apagado (Seguridad). Solo se enseña si de verdad nadie protege el equipo:
// un antivirus de terceros caducado o desactivado y Defender sin proteger. Nunca se quita uno vigente: el Rust
// vuelve a comprobarlo antes de desinstalar.
import { Loader2, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useConfirm, useToast } from "./feedback";
import type { PageId } from "./Sidebar";
import { Button, Card, Notice } from "./ui";
import { securityApi, type AvStaleInfo } from "../lib/api";

const STATE_TEXT = { expired: "caducado", off: "desactivado", snoozed: "en pausa", on: "activo" } as const;

export function AvStaleCard({ isAdmin, onNavigate, onChanged }: { isAdmin: boolean; onNavigate: (p: PageId) => void; onChanged?: () => void }) {
  const [info, setInfo] = useState<AvStaleInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Tras quitar el antivirus sin que Defender se encienda solo: se ofrece activarlo.
  const [needsEnable, setNeedsEnable] = useState(false);
  const toast = useToast();
  const { confirm, dialog } = useConfirm();

  const load = useCallback(() => {
    securityApi
      .avStale()
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);
  useEffect(load, [load]);

  const remove = async (programId: string, programName: string) => {
    const ok = await confirm({
      title: `¿Quitar ${programName}?`,
      body: (
        <div className="space-y-2">
          <p>Se abre el desinstalador de {programName}: sigue su asistente hasta el final.</p>
          <p className="text-[12px] text-mute">Al terminar se comprueba que Windows Defender se enciende solo. Si no, se ofrece activarlo. Queda apuntado en el Historial.</p>
        </div>
      ),
      confirmLabel: "Quitar",
      danger: true,
    });
    if (!ok) return;
    setBusy(`Quitando ${programName}…`);
    try {
      const r = await securityApi.avRemove(programId);
      if (!r.removed) toast("info", r.message || "No se quitó.");
      else if (r.defenderOn) toast("ok", `${r.message} Defender protege el equipo.${r.reboot ? " Reinicia para terminar." : ""}`);
      else {
        toast("info", `${r.message} Defender todavía no protege.${r.reboot ? " Reinicia el equipo y vuelve a mirar." : ""}`);
        setNeedsEnable(true);
      }
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(null);
      load();
      onChanged?.();
    }
  };

  const enable = async () => {
    setBusy("Activando Defender…");
    try {
      toast("ok", await securityApi.avEnableDefender());
      setNeedsEnable(false);
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(null);
      load();
      onChanged?.();
    }
  };

  const stale = info?.issue ? info.stale : [];
  // Defender sin proteger tras quitar el antivirus, aunque ya no quede ninguno caducado.
  if (!stale.length && !needsEnable) return null;

  return (
    <Card id="security-av-stale" title="El antivirus caducó y Defender está apagado" icon={<ShieldAlert size={14} />}>
      {stale.length > 0 && (
        <>
          <Notice tone="warn">Ningún antivirus protege este equipo ahora mismo: el de terceros ya no está vigente y Windows Defender no ha tomado el relevo.</Notice>
          <ul className="mt-3 space-y-2">
            {stale.map((s) => (
              <li key={s.name} className="flex flex-wrap items-center gap-3 rounded-lg border border-line px-3 py-2">
                <span className="min-w-0 flex-1 text-sm text-ink">
                  {s.name} <span className="text-warn">({STATE_TEXT[s.state]})</span>
                </span>
                {s.programs.length === 0 ? (
                  <button onClick={() => onNavigate("uninstall")} className="text-xs text-neon hover:underline">
                    No se encontró su desinstalador: búscalo en Programas
                  </button>
                ) : (
                  s.programs.map((p) => (
                    <Button key={p.id} kind="danger" disabled={!isAdmin || busy !== null} title={isAdmin ? undefined : "Pasa a Modo técnico para quitarlo"} onClick={() => remove(p.id, p.name)}>
                      Quitar el caducado y activar Defender{s.programs.length > 1 ? ` (${p.name})` : ""}
                    </Button>
                  ))
                )}
              </li>
            ))}
          </ul>
          {!isAdmin && <p className="mt-2 text-[11px] text-warn">Para quitarlo hace falta pasar a Modo técnico.</p>}
        </>
      )}
      {needsEnable && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Notice tone="warn">Se quitó el antivirus, pero Defender no se encendió solo.</Notice>
          <Button disabled={!isAdmin || busy !== null} title={isAdmin ? undefined : "Pasa a Modo técnico para activarlo"} onClick={enable}>
            Activar Defender
          </Button>
        </div>
      )}
      {busy && (
        <p className="mt-2 flex items-center gap-2 text-xs text-mute">
          <Loader2 size={12} className="animate-spin" /> {busy}
        </p>
      )}
      {dialog}
    </Card>
  );
}
