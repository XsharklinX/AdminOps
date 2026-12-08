// «Programas de la oficina»: los que eligió el técnico para este equipo, con su icono y un botón «Instalar».
// Los que Windows deja instalar sin administrador se instalan al momento; los demás quedan con un candado y
// «Pídelo a tu técnico» (no se puede saltar: lo decide el instalador de cada programa).
import { Check, Copy, Download, Loader2, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { appsApi, type CatalogApp } from "../lib/api";
import { APP_ABOUT } from "../lib/appAbout";
import { installUserApp, needsAdmin } from "../lib/userPanel";
import { AppIcon, forgetProgramIcons } from "./AppIcon";
import { useToast } from "./feedback";
import { Button, Card } from "./ui";

const LOCKED_KEY = "adminops.userapps.locked";
function lockedBefore(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(LOCKED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

type State = { kind: "busy" } | { kind: "done"; text: string } | { kind: "error"; text: string };

export function UserApps({ ids, host }: { ids: string[]; host: string }) {
  const toast = useToast();
  const [catalog, setCatalog] = useState<CatalogApp[] | null>(null);
  const [installed, setInstalled] = useState<Set<string>>(new Set());
  const [locked, setLocked] = useState<string[]>(lockedBefore);
  const [state, setState] = useState<Record<string, State>>({});
  const loadInstalled = () => appsApi.installed().then((l) => setInstalled(new Set(l.map((x) => x.toLowerCase()))), () => {});
  useEffect(() => {
    let alive = true;
    appsApi.catalog().then((c) => alive && setCatalog(c.apps), () => alive && setCatalog([]));
    void loadInstalled();
    return () => {
      alive = false;
    };
  }, []);

  const busy = Object.values(state).some((x) => x.kind === "busy");
  const install = async (a: CatalogApp) => {
    if (busy) return;
    setState((s) => ({ ...s, [a.id]: { kind: "busy" } }));
    try {
      const text = await installUserApp(a.id);
      setState((s) => ({ ...s, [a.id]: { kind: "done", text } }));
      forgetProgramIcons();
      void loadInstalled();
    } catch (e) {
      const text = String(e).replace(/^Error: /, "");
      if (needsAdmin(text)) {
        // Se recuerda: la próxima vez sale ya con el candado, sin volver a intentarlo.
        const next = [...new Set([...locked, a.id])];
        setLocked(next);
        try {
          localStorage.setItem(LOCKED_KEY, JSON.stringify(next));
        } catch {
          /* sin almacenamiento */
        }
        setState((s) => {
          const { [a.id]: _gone, ...rest } = s;
          return rest;
        });
      } else setState((s) => ({ ...s, [a.id]: { kind: "error", text } }));
    }
  };
  const ask = (a: CatalogApp) =>
    void navigator.clipboard.writeText(`Hola, necesito que me instalen ${a.name}${host ? ` en el equipo ${host}` : ""}. Pide administrador y no puedo instalarlo yo.`).then(
      () => toast("ok", "Mensaje copiado: pégalo en un correo o un chat a tu técnico."),
      () => toast("error", "No se pudo copiar."),
    );

  // En el orden que eligió el técnico; lo que ya no esté en el catálogo de esta versión no sale.
  const apps = catalog ? ids.flatMap((id) => catalog.filter((a) => a.id === id)) : null;
  return (
    <Card className="space-y-3 p-5">
      <div>
        <h3 className="text-[15px] font-semibold tracking-tight">Programas de la oficina</h3>
        <p className="text-xs text-mute">Los eligió tu técnico. Son seguros para este equipo.</p>
      </div>
      {!apps ? (
        <div className="flex items-center gap-2 py-4 text-sm text-mute">
          <Loader2 size={15} className="animate-spin" /> Leyendo la lista…
        </div>
      ) : (
        <div className="grid gap-2.5 lg:grid-cols-2">
          {apps.map((a) => {
            const st = state[a.id];
            const has = installed.has(a.id.toLowerCase()) || st?.kind === "done";
            const lock = !has && locked.includes(a.id);
            return (
              <div key={a.id} className="flex items-center gap-3 rounded-lg border border-line bg-panel p-3">
                <AppIcon name={a.name} id={a.id} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{a.name}</div>
                  <div className={`text-xs leading-snug ${st?.kind === "error" ? "text-warn" : "text-mute"}`}>
                    {st?.kind === "error" ? st.text : st?.kind === "busy" ? "Instalando: puede tardar unos minutos…" : lock ? "Necesita administrador para instalarse." : (APP_ABOUT[a.id] ?? "")}
                  </div>
                </div>
                {has ? (
                  <span className="flex shrink-0 items-center gap-1 rounded-full border border-ok/40 px-2.5 py-1 text-xs font-medium text-ok">
                    <Check size={12} /> instalado
                  </span>
                ) : lock ? (
                  <button type="button" onClick={() => ask(a)} title="Copia un mensaje para tu técnico" className="flex shrink-0 items-center gap-1.5 rounded-md border border-line-2 px-2.5 py-1.5 text-xs font-medium text-dim hover:border-neon/50 hover:text-ink">
                    <Lock size={12} /> Pídelo a tu técnico <Copy size={11} className="text-mute" />
                  </button>
                ) : (
                  <Button size="sm" onClick={() => void install(a)} disabled={busy}>
                    {st?.kind === "busy" ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} {st?.kind === "error" ? "Reintentar" : "Instalar"}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
