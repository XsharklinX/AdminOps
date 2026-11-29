// La barra del caso de ahora.
//
// Mientras hay un caso abierto se ve arriba en cualquier página: a quién se
// atiende, qué equipo, cuánto lleva y cuántas acciones van apuntadas. Todo lo
// que se hace en AdminOps queda en el diario, y al cerrar el caso se redacta la
// resolución con eso, para pegarla en el ticket en vez de escribirla de memoria.
import { WEB_TICKETS } from "../lib/features";
import { knowledgeApi } from "../lib/api";
import { SYMPTOMS } from "../lib/symptoms";
import { lastSymptom } from "../lib/lastSymptom";
import { CheckCircle2, ClipboardCheck, Copy, Crop, Loader2, Pencil, PictureInPicture, Save, Send, TicketPlus, Trash2, XCircle } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { logQuietly, casesApi, noteApi, portalsApi, workApi, type Case, type CaseAction, type CaseTones, type ClipRedacted } from "../lib/api";
import { CaseTemplate } from "./CaseTemplate";
import { CASE_CHANGED_EVENT, caseChanged, elapsed, OPEN_CASE_EVENT } from "../lib/currentCase";
import { goToPage } from "../lib/navigate";
import { lastPortalKey } from "../lib/portalState";
import { usePrefs } from "../lib/prefs";
import { usePolling } from "../hooks/usePolling";
import { useLiveEffect } from "../lib/useLiveEffect";
import { useToast } from "./feedback";
import { Button, inputClass, Modal, Notice } from "./ui";

/** Botón de la cabecera para abrir un caso cuando no hay ninguno. */
export function NewCaseButton({ hidden }: { hidden: boolean }) {
  const prefs = usePrefs();
  if (hidden || prefs.mode === "user") return null;
  return (
    <button
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CASE_EVENT, { detail: {} }))}
      data-tour="case"
      className="mr-1 flex h-8 items-center gap-1.5 rounded-lg bg-neon px-3 text-xs font-semibold text-on-neon shadow-sm transition-[filter] hover:brightness-110"
      title="Abrir un caso: lo que hagas queda apuntado y la resolución se redacta sola"
    >
      <TicketPlus size={13} /> <span className="group-data-[narrow=true]/top:hidden">Nuevo caso</span>
    </button>
  );
}

/** Lo que se tapó en un recorte, dicho en una línea. */
export function clipMessage(r: ClipRedacted): { kind: "ok" | "info" | "error"; text: string } {
  if (r.error) return { kind: "error", text: `Recorte en el portapapeles, pero sin tapar: ${r.error}` };
  if (r.covered > 0) return { kind: "ok", text: `Recorte listo: ${r.covered} ${r.covered === 1 ? "dato personal tapado" : "datos personales tapados"} (rutas, usuario o equipo). Pégalo con Ctrl+V.` };
  return { kind: "info", text: r.words > 0 ? "Recorte listo, sin datos personales a la vista. Pégalo con Ctrl+V." : "Recorte listo. Pégalo con Ctrl+V." };
}

export function CaseBar({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const prefs = usePrefs();
  const [current, setCurrent] = useState<Case | null>(null);
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [dialog, setDialog] = useState<{ kind: "new" | "edit"; prefill: Partial<Case> } | { kind: "close" } | null>(null);
  const toast = useToast();

  const reload = useCallback(() => {
    void casesApi
      .current()
      .then((c) => setCurrent(c))
      .catch(logQuietly("CaseBar"));
  }, []);

  useEffect(() => {
    reload();
    window.addEventListener(CASE_CHANGED_EVENT, reload);
    // Un caso abierto desde la nota de llamada, que es otra ventana.
    const off = listen("case-changed", reload);
    return () => {
      window.removeEventListener(CASE_CHANGED_EVENT, reload);
      void off.then((f) => f());
    };
  }, [reload]);

  // Abrir un caso desde cualquier sitio (ficha de la persona, Ctrl+K, cabecera).
  useEffect(() => {
    const onOpen = (e: Event) => {
      const prefill = (e as CustomEvent<Partial<Case>>).detail ?? {};
      if (current) {
        toast("info", "Ya tienes un caso abierto. Ciérralo antes de abrir otro.");
        setDialog({ kind: "close" });
        return;
      }
      setDialog({ kind: "new", prefill });
    };
    window.addEventListener(OPEN_CASE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CASE_EVENT, onOpen);
  }, [current, toast]);

  // El recorte de pantalla avisa de lo que tapó (el OCR va por detrás, en Rust).
  useEffect(() => {
    const show = (r: ClipRedacted) => {
      const m = clipMessage(r);
      toast(m.kind, m.text);
    };
    const off = listen<ClipRedacted>("screen-clip", (e) => show(e.payload));
    // «Tapar datos personales del portapapeles», desde Ctrl+K.
    const onClip = (e: Event) => show((e as CustomEvent<ClipRedacted>).detail);
    window.addEventListener("adminops:clip", onClip);
    return () => {
      window.removeEventListener("adminops:clip", onClip);
      void off.then((f) => f());
    };
  }, [toast]);

  // Los diálogos tapan los portales (sus vistas van por encima de la interfaz).
  useEffect(() => onOpenChange?.(dialog !== null), [dialog, onOpenChange]);

  // Reloj del caso y acciones apuntadas, solo mientras hay uno abierto y la ventana se ve.
  const readActions = useCallback(
    () =>
      casesApi
        .actions()
        .then((a) => {
          setCount(a.length);
          const u = a[a.length - 1];
          // Si la acción midió algo, su «antes → después» va al lado.
          setLast(u ? (u.measure ? `${u.title} (${u.measure})` : u.title) : null);
        })
        .catch(logQuietly("CaseBar")),
    [],
  );
  useEffect(() => {
    if (!current) return;
    void readActions();
    const leer = () => void readActions();
    window.addEventListener("focus", leer);
    return () => window.removeEventListener("focus", leer);
  }, [current, readActions]);
  usePolling(() => setNow(Date.now() / 1000), 1000, { enabled: !!current });
  usePolling(readActions, 10_000, { enabled: !!current });

  if (prefs.mode === "user") return null;

  return (
    <>
      {current && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-neon/25 bg-neon/[0.07] px-8 py-2 text-[13px]">
          <span className="flex items-center gap-1.5 rounded-full border border-neon/40 px-2 py-0.5 text-xs text-neon">
            <span className="size-1.5 rounded-full bg-neon" />
            {current.ticket ? `Caso ${current.ticket}` : "Caso abierto"}
          </span>
          {current.person && <span className="font-medium text-ink">{current.person}</span>}
          {current.machine && <span className="font-mono text-xs text-dim">{current.machine}</span>}
          <span className="font-mono text-xs text-neon tabular">{elapsed(now - current.started)}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-mute" title={last ?? undefined}>
            {count === 0 ? "Nada apuntado todavía: lo que hagas en AdminOps aparecerá solo." : `${count} ${count === 1 ? "acción apuntada" : "acciones apuntadas"} · última: ${last}`}
          </span>
          <button
            onClick={() => void noteApi.screenClip().catch((e) => toast("error", String(e)))}
            className="rounded-md p-1 text-mute hover:bg-panel-2 hover:text-ink"
            title="Recorte de pantalla: se tapan solas las rutas, el usuario y el equipo, y queda en el portapapeles para pegarlo en el ticket"
          >
            <Crop size={13} />
          </button>
          <button
            onClick={() => void workApi.miniAdminOps().catch(logQuietly("CaseBar"))}
            className="rounded-md p-1 text-mute hover:bg-panel-2 hover:text-ink"
            title="AdminOps en miniatura"
          >
            <PictureInPicture size={13} />
          </button>
          <button onClick={() => setDialog({ kind: "edit", prefill: current })} className="rounded-md p-1 text-mute hover:bg-panel-2 hover:text-ink" title="Editar el caso">
            <Pencil size={13} />
          </button>
          <Button onClick={() => setDialog({ kind: "close" })}>
            <ClipboardCheck size={14} /> Cerrar caso
          </Button>
        </div>
      )}

      {dialog && dialog.kind !== "close" && (
        <CaseEditor
          mode={dialog.kind}
          prefill={dialog.prefill}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            caseChanged();
          }}
        />
      )}
      {dialog?.kind === "close" && current && (
        <CloseDialog
          current={current}
          onClose={() => setDialog(null)}
          onClosed={() => {
            setDialog(null);
            setCount(0);
            setLast(null);
            caseChanged();
          }}
        />
      )}
    </>
  );
}

/** Abrir un caso nuevo o cambiar los datos del abierto. */
function CaseEditor({ mode, prefill, onClose, onSaved }: { mode: "new" | "edit"; prefill: Partial<Case>; onClose: () => void; onSaved: () => void }) {
  const [c, setC] = useState<Partial<Case>>({ ticket: "", person: "", sam: "", machine: "", notes: "", ...prefill });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === "new") await casesApi.open(c);
      else await casesApi.update(c);
      onSaved();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  };

  const field = (key: "ticket" | "person" | "machine", label: string, placeholder: string, mono = false) => (
    <label className="block">
      <span className="mb-1 block text-xs text-dim">{label}</span>
      <input value={c[key] ?? ""} onChange={(e) => setC({ ...c, [key]: e.target.value })} placeholder={placeholder} className={`${inputClass} ${mono ? "font-mono" : ""}`} />
    </label>
  );

  return (
    <Modal
      title={mode === "new" ? "Nuevo caso" : "Editar el caso"}
      onClose={onClose}
      width="w-[520px]"
      footer={
        <>
          {error && <Notice tone="error" where="Caso" className="mr-auto max-w-64">{error}</Notice>}
          <Button kind="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            {busy && <Loader2 size={14} className="animate-spin" />} {mode === "new" ? "Abrir caso" : "Guardar"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          {field("ticket", "Ticket", "#4521")}
          {field("machine", "Equipo", "PC-CONTA-03", true)}
        </div>
        {field("person", "Persona", "María Pérez")}
        <label className="block">
          <span className="mb-1 block text-xs text-dim">Qué le pasa</span>
          <textarea value={c.notes ?? ""} onChange={(e) => setC({ ...c, notes: e.target.value })} rows={3} placeholder="No imprime desde esta mañana…" className={inputClass} />
        </label>
        {mode === "new" && (
          <p className="text-[11px] text-mute">
            Todo es opcional. Mientras el caso esté abierto, lo que hagas en AdminOps queda apuntado solo, y al cerrarlo se redacta la resolución para el ticket.
          </p>
        )}
      </div>
    </Modal>
  );
}

/** Cerrar el caso: la resolución redactada, editable, lista para el ticket. */
function CloseDialog({ current, onClose, onClosed }: { current: Case; onClose: () => void; onClosed: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [tones, setTones] = useState<CaseTones | null>(null);
  const [tone, setTone] = useState<keyof CaseTones>("technical");
  const [busy, setBusy] = useState<"close" | "paste" | "discard" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // «¿Qué lo arregló?»: se apunta para que las soluciones aprendan de lo que funcionó.
  const [topic, setTopic] = useState(() => lastSymptom() ?? "");
  const [fix, setFix] = useState("");
  const [doneActions, setDoneActions] = useState<string[]>([]);
  const [actions, setActions] = useState<CaseAction[]>([]);
  const [template, setTemplate] = useState(false);
  const toast = useToast();

  useLiveEffect((vigente) => {
    void casesApi
      .actions()
      .then((a) => {
        if (!vigente()) return;
        setActions(a);
        const ok = a.filter((x) => x.ok).map((x) => x.title);
        setDoneActions([...new Set(ok)].reverse());
        // Lo último que se hizo bien suele ser lo que lo arregló.
        if (ok.length) setFix((f) => f || ok[ok.length - 1]);
      })
      .catch(() => undefined);
    void casesApi
      .draft()
      .then((t) => vigente() && setText(t))
      .catch((e) => vigente() && setError(String(e)));
    void casesApi
      .tones()
      .then((t) => vigente() && setTones(t))
      .catch(() => undefined);
  }, []);

  const copy = () =>
    navigator.clipboard.writeText(text ?? "").then(
      () => true,
      () => false,
    );

  const paste = async () => {
    if (!text) return;
    setBusy("paste");
    try {
      await copy();
      let id: string | null = null;
      try {
        id = localStorage.getItem(lastPortalKey(""));
      } catch {
        /* sin almacenamiento */
      }
      const escrito = id ? await portalsApi.insertText(id, text) : false;
      toast(
        escrito ? "ok" : "info",
        escrito
          ? "Escrito en el campo del ticket. Revísalo y guárdalo en el portal."
          : "Copiado. En el portal de Tickets, pulsa en el campo de la resolución y pega con Ctrl+V.",
      );
      goToPage("tickets");
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(null);
    }
  };

  const close = async () => {
    setBusy("close");
    try {
      await casesApi.close(text ?? "");
      if (topic && fix.trim()) void knowledgeApi.record(topic, fix.trim()).catch(() => undefined);
      toast("ok", "Caso cerrado. Queda en la ficha de la persona.");
      onClosed();
    } catch (e) {
      setError(String(e));
      setBusy(null);
    }
  };

  const discard = async () => {
    setBusy("discard");
    try {
      await casesApi.discard();
      onClosed();
    } catch (e) {
      setError(String(e));
      setBusy(null);
    }
  };

  return (
    <Modal
      title="Cerrar el caso"
      onClose={onClose}
      width="w-[620px]"
      footer={
        <>
          {confirmDiscard ? (
            <div className="mr-auto flex items-center gap-2 text-xs text-bad">
              <Notice tone="warn">¿Descartarlo sin guardar?</Notice>
              <button onClick={() => void discard()} className="font-medium underline" disabled={busy !== null}>
                Sí, descartar
              </button>
              <button onClick={() => setConfirmDiscard(false)} className="text-mute hover:text-ink">
                No
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmDiscard(true)} className="mr-auto flex items-center gap-1 text-xs text-mute hover:text-bad" title="Para un caso abierto por error">
              <Trash2 size={12} /> Descartar
            </button>
          )}
          <Button kind="ghost" onClick={() => void copy().then((ok) => toast(ok ? "ok" : "error", ok ? "Resolución copiada." : "No se pudo copiar."))} disabled={!text}>
            <Copy size={14} /> Copiar
          </Button>
          {WEB_TICKETS && (
            <Button kind="ghost" onClick={() => void paste()} disabled={!text || busy !== null} title="Escribe la resolución en el campo del ticket que tengas seleccionado en el portal">
              {busy === "paste" ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Pegar en Tickets
            </Button>
          )}
          <Button kind="secondary" onClick={() => setTemplate(true)} disabled={busy !== null}>
            <Save size={14} /> Guardar como plantilla
          </Button>
          <Button onClick={() => void close()} disabled={text === null || busy !== null}>
            {busy === "close" ? <Loader2 size={14} className="animate-spin" /> : <ClipboardCheck size={14} />} Cerrar caso
          </Button>
        </>
      }
    >
      {error && <Notice tone="error" where="Caso" className="mb-3">{error}</Notice>}
      {actions.length > 0 && (
        <ul className="mb-3 max-h-40 divide-y divide-line/60 overflow-y-auto rounded-lg border border-line text-[13px]" aria-label="Acciones apuntadas">
          {actions.map((a, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-1.5">
              {a.ok ? <CheckCircle2 size={13} className="shrink-0 text-ok" /> : <XCircle size={13} className="shrink-0 text-bad" />}
              <span className="min-w-0 flex-1 truncate text-ink">{a.title}</span>
              {a.measure && <span className="shrink-0 font-mono text-xs text-ok">{a.measure}</span>}
            </li>
          ))}
        </ul>
      )}
      {template && <CaseTemplate current={current} onClose={() => setTemplate(false)} />}
      {text === null && !error ? (
        <p className="flex items-center gap-2 text-sm text-mute">
          <Loader2 size={14} className="animate-spin" /> Redactando la resolución…
        </p>
      ) : (
        <>
          {tones && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Tono de la resolución">
              <span className="text-[11px] text-mute">Contarlo de forma:</span>
              {(
                [
                  ["brief", "Breve (ticket)"],
                  ["friendly", "Para la persona"],
                  ["technical", "Técnica"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tone === id}
                  onClick={() => {
                    setTone(id);
                    setText(tones[id]);
                  }}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${tone === id ? "border-neon/50 bg-neon/10 text-neon" : "border-line text-dim hover:text-ink"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <textarea value={text ?? ""} onChange={(e) => setText(e.target.value)} rows={11} className={`${inputClass} font-mono text-[12.5px] leading-relaxed`} aria-label="Resolución del caso" />
          <div className="mt-3 rounded-lg border border-line bg-void/30 p-3">
            <p className="mb-2 text-xs font-medium text-ink">¿Qué lo arregló? <span className="font-normal text-mute">(opcional: así cada problema ordena sus soluciones por lo que de verdad funciona)</span></p>
            <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
              <select value={topic} onChange={(e) => setTopic(e.target.value)} className={inputClass} aria-label="Qué problema era">
                <option value="">Qué problema era…</option>
                {SYMPTOMS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <input value={fix} onChange={(e) => setFix(e.target.value)} list="case-fixes" placeholder="Vaciar la cola de impresión, cambiar el cable…" className={inputClass} aria-label="Qué lo arregló" />
              <datalist id="case-fixes">
                {doneActions.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-mute">
            Sale del Historial: cada línea es algo que se hizo de verdad en AdminOps. Puedes retocarla antes de pegarla.
            {WEB_TICKETS && " Para «Pegar en Tickets», deja antes seleccionado en el portal el campo donde va la resolución."}
          </p>
        </>
      )}
    </Modal>
  );
}
