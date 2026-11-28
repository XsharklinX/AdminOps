// La ficha del equipo al instante: se enseña lo último que se leyó (guardado en Rust) y se vuelve a leer por detrás.
import { useCallback, useState } from "react";
import { sheetApi, type MachineSheet } from "./api";
import { ago } from "./format";
import { useLiveEffect } from "./useLiveEffect";

/** «actualizado hace 2 min». */
export const updatedText = (at: number | null, now = Date.now()): string => (at ? `actualizado ${ago(at, now)}` : "");

/**
 * `autoLoad`: leerla al abrir aunque no haya nada guardado. Con algo guardado se enseña de inmediato
 * y se relee siempre, así que la pantalla nunca espera a Windows.
 */
export function useMachineSheet(autoLoad: boolean) {
  const [sheet, setSheet] = useState<MachineSheet | null>(null);
  /** Segundos epoch de lo que se está enseñando. */
  const [at, setAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setSheet(await sheetApi.get());
      setAt(Math.floor(Date.now() / 1000));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  useLiveEffect(
    (vigente) => {
      void (async () => {
        const saved = await sheetApi.cached().catch(() => null);
        if (!vigente()) return;
        if (saved) {
          setSheet(saved.sheet);
          setAt(saved.at);
        }
        if (saved || autoLoad) await refresh();
      })();
    },
    [autoLoad, refresh],
  );

  return { sheet, at, busy, error, refresh };
}
