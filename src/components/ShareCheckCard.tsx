// «No puedo entrar a la carpeta compartida»: se escribe \\servidor\recurso y se comprueba, en orden, lo que suele romper el acceso.
import { FolderSearch, FolderOpen, Loader2, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { useToast } from "./feedback";
import { CheckRows } from "./CheckRows";
import { Button, Card, inputClass, Notice } from "./ui";
import { officeApi, shareCheckApi, type ShareCheck, type ShareFixId } from "../lib/api";
import { shareOpenError } from "../lib/errors";

export function ShareCheckCard({ isAdmin }: { isAdmin: boolean }) {
  const [path, setPath] = useState("");
  const [result, setResult] = useState<ShareCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastPath = useRef("");
  const toast = useToast();

  const check = async (p = path) => {
    const target = p.trim();
    if (!target) return;
    setBusy(true);
    setError(null);
    lastPath.current = target;
    try {
      setResult(await shareCheckApi.check(target));
    } catch (e) {
      setResult(null);
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const fix = async (id: string) => {
    if (!result) return;
    const host = result.host;
    const run: Record<ShareFixId, () => Promise<string>> = {
      "forget-credential": () => shareCheckApi.forgetCredential(host),
      "close-connections": () => shareCheckApi.closeConnections(host),
      "private-network": () => shareCheckApi.privateNetwork(host),
    };
    const action = run[id as ShareFixId];
    if (!action) return;
    if (id === "private-network" && !isAdmin) {
      toast("error", "Para cambiar el tipo de red hace falta pasar a Modo técnico.");
      return;
    }
    setBusy(true);
    try {
      toast("ok", await action());
      await check(result.path);
    } catch (e) {
      toast("error", String(e));
      setBusy(false);
    }
  };

  return (
    <Card title="Carpeta compartida" icon={<FolderSearch size={14} />} className="col-span-12">
      <p className="mb-3 text-xs text-dim">Para «no puedo entrar a la carpeta del servidor». Escribe su ruta y se comprueba el nombre, la conexión, la red, las claves guardadas y si la carpeta se abre.</p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <input value={path} onChange={(e) => setPath(e.target.value)} placeholder={"\\\\servidor\\recurso"} spellCheck={false} aria-label="Ruta de la carpeta compartida" className={`${inputClass} min-w-64 flex-1 font-mono`} />
        <Button onClick={() => check()} disabled={busy || !path.trim()}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <FolderSearch size={13} />} Comprobar
        </Button>
      </form>
      {busy && <p className="mt-3 text-xs text-mute">Comprobando (puede tardar unos segundos si el servidor no contesta)…</p>}
      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {result && (
        <div className="mt-4 space-y-3">
          <CheckRows
            rows={result.steps}
            busy={busy}
            onFix={(id) => void fix(id)}
            extra={(r) =>
              r.id === "open" && result.openRaw ? (
                <p className="mt-1 text-xs text-bad select-text">{shareOpenError(result.openCode, result.openRaw)}</p>
              ) : null
            }
          />
          <div className="flex flex-wrap gap-2">
            <Button kind="ghost" onClick={() => check(result.path)} disabled={busy}>
              <RefreshCw size={13} /> Probar de nuevo
            </Button>
            <Button kind="ghost" onClick={() => officeApi.openNetworkPath(result.path)} disabled={busy}>
              <FolderOpen size={13} /> Abrir la carpeta
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
