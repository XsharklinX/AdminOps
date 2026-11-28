// «La hora del equipo está mal»: compara el reloj con un servidor de hora, mira la zona y el servicio de hora.
import { Clock, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useToast } from "./feedback";
import { CheckRows } from "./CheckRows";
import { Button, Card, Notice } from "./ui";
import { timeCheckApi, toolboxApi, tweaksApi, type TimeCheck } from "../lib/api";

export function TimeCheckCard({ isAdmin }: { isAdmin: boolean }) {
  const [result, setResult] = useState<TimeCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await timeCheckApi.check());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const fix = async (id: string) => {
    if (id === "zone") {
      try {
        await toolboxApi.launch("timedate");
      } catch (e) {
        toast("error", String(e));
      }
      return;
    }
    if (!isAdmin) {
      toast("error", "Para sincronizar la hora hace falta pasar a Modo técnico.");
      return;
    }
    setBusy(true);
    try {
      const r = await tweaksApi.run("repair.time-sync");
      toast("ok", r.message || "Hora sincronizada.");
      setBusy(false);
      await check();
    } catch (e) {
      toast("error", String(e));
      setBusy(false);
    }
  };

  return (
    <Card
      title="Hora del equipo"
      icon={<Clock size={14} />}
      className="col-span-12"
      right={
        <Button kind="ghost" onClick={check} disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {result ? "Volver a comprobar" : "Comprobar la hora"}
        </Button>
      }
    >
      <p className="mb-3 text-xs text-dim">Para «la hora está mal», webs con error de certificado o inicios de sesión que fallan. Compara el reloj con un servidor de hora de Internet.</p>
      {error && <Notice tone="error">{error}</Notice>}
      {busy && !result && <p className="text-xs text-mute">Comparando el reloj con un servidor de hora…</p>}
      {result && <CheckRows rows={result.steps} busy={busy} onFix={(id) => void fix(id)} />}
    </Card>
  );
}
