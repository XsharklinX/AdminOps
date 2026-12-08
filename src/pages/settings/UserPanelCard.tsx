// Ajustes → Inicio y ventana → «Lo que ve el usuario en su Panel»: el técnico decide qué herramientas, qué arreglos
// rápidos y qué programas salen en el Panel del modo usuario de este equipo. Es para todos sus usuarios (ProgramData),
// así que solo se cambia en modo técnico; viaja con la configuración de la empresa.
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../../components/AppIcon";
import { useToast } from "../../components/feedback";
import { Button, Card, inputClass, Modal, Toggle } from "../../components/ui";
import { api, appsApi, type CatalogApp } from "../../lib/api";
import { compact, userPanelApi, useUserPanel, USER_FIXES, USER_TOOLS, type UserFixId, type UserPanelConfig, type UserToolId } from "../../lib/userPanel";
import { Row } from "./shared";

/** Tope de programas de la oficina (el mismo que en `userpanel.rs`). */
const MAX_APPS = 60;
const TOOL_IDS = USER_TOOLS.map((t) => t.id);
const FIX_IDS = USER_FIXES.map((f) => f.id);

export function UserPanelCard() {
  const cfg = useUserPanel();
  const toast = useToast();
  // Es el Panel de todos los usuarios del equipo: solo se cambia en modo técnico.
  const [tech, setTech] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    api.isAdmin().then(setTech, () => setTech(false));
    void userPanelApi.load();
  }, []);
  const save = (next: UserPanelConfig, done = "Panel de los usuarios guardado.") =>
    userPanelApi.save(next).then(
      () => toast("ok", done),
      (e) => toast("error", String(e)),
    );
  const tools = cfg.tools ?? TOOL_IDS;
  const fixes = cfg.fixes ?? FIX_IDS;
  // En el orden de fábrica, como se verán.
  const toggleTool = (id: UserToolId, on: boolean) => void save({ ...cfg, tools: compact(TOOL_IDS.filter((t) => (t === id ? on : tools.includes(t))), TOOL_IDS) });
  const toggleFix = (id: UserFixId, on: boolean) => void save({ ...cfg, fixes: compact(FIX_IDS.filter((f) => (f === id ? on : fixes.includes(f))), FIX_IDS) });
  const factory = cfg.tools === null && cfg.fixes === null && !cfg.hideSymptoms && !cfg.hideData && cfg.apps.length === 0;
  const chip = (key: string, label: string, on: boolean, change: (v: boolean) => void) => (
    <label key={key} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${on ? "border-neon/50 text-ink" : "border-line-2 text-mute"}`}>
      <input type="checkbox" className="accent-[#5b8def]" checked={on} disabled={!tech} onChange={(e) => change(e.target.checked)} />
      {label}
    </label>
  );
  return (
    <Card title="Lo que ve el usuario en su Panel">
      <Row title="Herramientas que ve" sub="Las de la barra de uso rápido, dentro del Panel del modo usuario: con su icono y su nombre. Para todos los usuarios de este equipo.">
        <div className="flex max-w-md flex-wrap justify-end gap-1.5">{USER_TOOLS.map((t) => chip(t.id, t.name, tools.includes(t.id), (v) => toggleTool(t.id, v)))}</div>
      </Row>
      <Row title="Arreglos que puede usar" sub="Los arreglos rápidos del Panel. Todos funcionan sin administrador y ninguno borra nada del usuario.">
        <div className="flex max-w-md flex-wrap justify-end gap-1.5">{USER_FIXES.map((f) => chip(f.id, f.title, fixes.includes(f.id), (v) => toggleFix(f.id, v)))}</div>
      </Row>
      <Row title="Los problemas más comunes en el Panel" sub="«¿Qué le pasa al equipo?»: seis problemas habituales que abren su arreglo guiado de Solucionar problemas.">
        <Toggle checked={!cfg.hideSymptoms} disabled={!tech} onChange={(v) => void save({ ...cfg, hideSymptoms: !v })} />
      </Row>
      <Row title="Datos de este equipo en el Panel" sub="Nombre del equipo, dirección en la red, Windows y sesión, con «Copiar todo», para dictarlos por teléfono.">
        <Toggle checked={!cfg.hideData} disabled={!tech} onChange={(v) => void save({ ...cfg, hideData: !v })} />
      </Row>
      <Row title="Programas de la oficina" sub="Los programas del catálogo que el usuario puede instalar por su cuenta. Los que piden administrador le saldrán con un candado y «Pídelo a tu técnico».">
        <div className="flex items-center gap-3">
          <span className="text-xs text-mute">{cfg.apps.length ? (cfg.apps.length === 1 ? "1 programa" : `${cfg.apps.length} programas`) : "Ninguno: no ve la pantalla «Programas»"}</span>
          <Button kind="secondary" size="sm" disabled={!tech} onClick={() => setPicking(true)}>
            Elegir…
          </Button>
        </div>
      </Row>
      <p className="mt-3 text-[11px] text-mute">
        {tech ? "Vale para todos los usuarios de este equipo y va en la configuración de la empresa (Datos y copias), para llevarlo a los demás." : "Es de todos los usuarios de este equipo: para cambiarlo, pasa a modo técnico (administrador)."}
        {tech && !factory && (
          <>
            {" "}
            <button type="button" className="underline-offset-2 hover:text-ink hover:underline" onClick={() => void save({ tools: null, fixes: null, hideSymptoms: false, hideData: false, apps: [] }, "Panel de los usuarios: el de fábrica.")}>
              Volver a lo de fábrica
            </button>
          </>
        )}
      </p>
      {picking && (
        <AppPicker
          chosen={cfg.apps}
          onClose={() => setPicking(false)}
          onSave={(apps) => {
            setPicking(false);
            void save({ ...cfg, apps }, apps.length ? "Programas de la oficina guardados." : "Programas de la oficina: ninguno.");
          }}
        />
      )}
    </Card>
  );
}

function AppPicker({ chosen, onClose, onSave }: { chosen: string[]; onClose: () => void; onSave: (apps: string[]) => void }) {
  const [catalog, setCatalog] = useState<CatalogApp[] | null>(null);
  const [picked, setPicked] = useState<string[]>(chosen);
  const [query, setQuery] = useState("");
  useEffect(() => {
    appsApi.catalog().then((c) => setCatalog(c.apps), () => setCatalog([]));
  }, []);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = catalog ?? [];
    return q ? list.filter((a) => `${a.name} ${a.id}`.toLowerCase().includes(q)) : list;
  }, [catalog, query]);
  const full = picked.length >= MAX_APPS;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_APPS ? p : [...p, id]));
  return (
    <Modal
      title="Programas de la oficina"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-xs text-mute">
            {picked.length} de {MAX_APPS} como mucho
          </span>
          <Button kind="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onSave(picked)}>Guardar</Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-mute">Marca los que el usuario podrá instalar desde su Panel, sin llamarte.</p>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-mute" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar en el catálogo…" aria-label="Buscar en el catálogo" className={`${inputClass} w-full pl-8`} />
        </div>
        <div className="max-h-[46vh] space-y-1 overflow-y-auto pr-1">
          {!catalog && <p className="py-4 text-center text-sm text-mute">Leyendo el catálogo…</p>}
          {catalog && !shown.length && <p className="py-4 text-center text-sm text-mute">Nada con ese nombre en el catálogo.</p>}
          {shown.map((a) => {
            const on = picked.includes(a.id);
            return (
              <label key={a.id} className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-sm ${on ? "border-neon/50 bg-neon/10 text-ink" : "border-transparent text-dim hover:bg-panel-2"} ${!on && full ? "opacity-50" : ""}`}>
                <input type="checkbox" className="accent-[#5b8def]" checked={on} disabled={!on && full} onChange={() => toggle(a.id)} />
                <AppIcon name={a.name} id={a.id} size={22} />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
              </label>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
