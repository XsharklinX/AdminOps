import { listen } from "@tauri-apps/api/event";
import { BellOff, FileText, Pin, Plus, Search, StickyNote, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { logQuietly } from "../lib/api/core";
import { dataCryptApi } from "../lib/api/datacrypt";
import { checkCount, CHECK_RE, fmtReminder, notesApi, NOTES_CHANGED_EVENT, remindOptions, repeatOptions, toggleCheck, type Note } from "../lib/api/notebook";
import { matchNote, type ImageHit } from "../lib/noteSearch";
import { BUILTIN_TEMPLATES, deleteUserTemplate, loadUserTemplates, saveUserTemplate, type NoteTemplate } from "../lib/noteTemplates";
import { useConfirm, useToast } from "./feedback";
import { NoteImage } from "./NoteImage";
import { Button, EmptyState, Notice } from "./ui";

const fmt = (ms: number) => new Date(ms).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** El texto de la tarjeta: las líneas «[ ] algo» son casillas que se marcan con un clic (sin abrir la nota). */
function NoteBody({ text, onToggle }: { text: string; onToggle: (line: number) => void }) {
  const lines = text.split("\n");
  const shown = lines.slice(0, 7);
  return (
    <div className="mt-1 space-y-0.5 text-[13px] text-dim">
      {shown.map((l, i) => {
        const m = CHECK_RE.exec(l);
        if (!m) return l.trim() ? <p key={i} className="truncate">{l}</p> : null;
        const done = m[2] !== " ";
        return (
          <label key={i} className="flex cursor-pointer items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" className="accent-[var(--color-neon)]" checked={done} onChange={() => onToggle(i)} />
            <span className={`truncate ${done ? "text-mute line-through" : "text-ink"}`}>{m[3]}</span>
          </label>
        );
      })}
      {lines.length > shown.length && <p className="text-mute">…</p>}
    </div>
  );
}

/**
 * Lo buscado está dentro de una captura de la nota: la captura entera, con su zona marcada, y el trozo de texto que
 * leyó el OCR. La imagen va a su tamaño (sin recortar) para que las zonas caigan en su sitio.
 */
function CaptureHit({ hit }: { hit: ImageHit }) {
  return (
    <div className="mt-2">
      <p className="mb-1 text-[11px] text-neon">Encontrado dentro de una captura</p>
      <div className="relative overflow-hidden rounded-md border border-line">
        <NoteImage src={hit.image} alt="Captura de la nota" className="block h-auto w-full" />
        {hit.boxes.map((b, i) => (
          <span
            key={i}
            aria-hidden
            className="pointer-events-none absolute rounded-[3px] bg-warn/35 ring-2 ring-warn"
            style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
          />
        ))}
      </div>
      <p className="mt-1 line-clamp-2 rounded-md border border-line bg-void/60 px-2 py-1 text-[11px] break-words text-dim">
        {hit.snippet[0]}
        <mark className="rounded-[3px] bg-warn/30 px-0.5 text-ink">{hit.snippet[1]}</mark>
        {hit.snippet[2]}
      </p>
    </div>
  );
}

/**
 * El cuaderno de «Notas»: todo lo apuntado con la nota rápida (Ctrl+Alt+N o la barra de uso rápido), en una galería
 * de tarjetas. Buscar, fijar arriba, abrir para editar y borrar.
 */
export function Notebook({ openId = null, onOpened }: { openId?: string | null; onOpened?: () => void } = {}) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [q, setQ] = useState("");
  const [edit, setEditState] = useState<Note | null>(null);
  // Cómo estaba la nota al abrirla: para saber si hay cambios sin guardar.
  const [orig, setOrig] = useState<Note | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [userTpl, setUserTpl] = useState<NoteTemplate[]>([]);
  useEffect(() => {
    let alive = true;
    void loadUserTemplates().then((l) => alive && setUserTpl(l));
    return () => {
      alive = false;
    };
  }, []);
  const [tplMsg, setTplMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  // Con las notas cifradas y sin la clave abierta, la lista sale vacía: se avisa para que no parezca que no hay notas.
  const [locked, setLocked] = useState(false);
  const load = useCallback(() => {
    notesApi.list().then(setNotes, (e) => toast("error", String(e)));
    dataCryptApi.status().then((d) => setLocked(d.enabled && !d.unlocked), logQuietly("Notebook.status"));
  }, [toast]);
  useEffect(() => {
    load();
    const off = listen(NOTES_CHANGED_EVENT, load);
    return () => void off.then((f) => f());
  }, [load]);
  // Pedida desde Ctrl+K: se abre como al tocar su tarjeta (pregunta si la abierta tiene cambios) y se avisa de que
  // ya está, para poder pedirla otra vez.
  const openRef = useRef<(n: Note | null) => Promise<void>>(async () => {});
  useEffect(() => {
    if (!openId || !notes) return;
    const n = notes.find((x) => x.id === openId);
    onOpened?.();
    if (n) void openRef.current(n);
  }, [openId, notes, onOpened]);
  // Con la búsqueda también entra lo leído dentro de las capturas (OCR de Windows, al guardar la nota).
  const shown = useMemo(
    () =>
      (notes ?? []).flatMap((n) => {
        const m = matchNote(n, q);
        return m ? [{ n, hit: m.inText ? null : m.image }] : [];
      }),
    [notes, q],
  );
  const dirty = !!edit && (!orig || edit.title !== orig.title || edit.text !== orig.text || (edit.images ?? []).join("|") !== (orig.images ?? []).join("|") || (edit.remindAt ?? null) !== (orig.remindAt ?? null) || (edit.remindRepeat ?? null) !== (orig.remindRepeat ?? null));
  // Pegar una captura en la nota (Ctrl+V con una imagen en el portapapeles).
  const pasteImage = (e: React.ClipboardEvent) => {
    if (!edit) return;
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      if (f.size > 2_200_000) {
        toast("error", "La imagen es demasiado grande (unos 2 MB como mucho).");
        continue;
      }
      const r = new FileReader();
      r.onload = () =>
        setEditState((cur) => {
          if (!cur || typeof r.result !== "string") return cur;
          const images = cur.images ?? [];
          if (images.length >= 6) {
            toast("error", "Como mucho 6 imágenes por nota.");
            return cur;
          }
          return { ...cur, images: [...images, r.result] };
        });
      r.readAsDataURL(f);
    }
  };
  // Salir de la pestaña o de la página con cambios sin guardar: se guardan solos (no hay a quién preguntar).
  const pending = useRef<Note | null>(null);
  pending.current = dirty && edit && (edit.title.trim() || edit.text.trim() || (edit.images ?? []).length) ? edit : null;
  useEffect(
    () => () => {
      // Desmontada no hay dónde enseñar el error: al menos queda en el registro de AdminOps.
      if (pending.current) void notesApi.save(pending.current).catch(logQuietly("Notebook.saveOnLeave"));
    },
    [],
  );
  const setEdit = (n: Note | null) => {
    setEditState(n);
    setOrig(n);
  };
  // Abrir otra nota (o cerrar) con cambios sin guardar: se pregunta antes de perderlos.
  const open = async (n: Note | null) => {
    if (n && edit && n.id && n.id === edit.id) return;
    if (dirty && !(await confirm({ title: "Cambios sin guardar", body: "La nota abierta tiene cambios que no se han guardado.", confirmLabel: "Descartarlos", danger: true }))) return;
    setEdit(n);
  };
  openRef.current = open;
  // Guardar desde el editor lo cierra; fijar otra nota desde su tarjeta no toca lo que se está escribiendo.
  const save = async (n: Note, fromEditor: boolean) => {
    try {
      const saved = await notesApi.save(n);
      if (fromEditor) setEdit(null);
      else if (edit && edit.id && edit.id === n.id) {
        setEditState({ ...edit, pinned: saved.pinned, updated: saved.updated });
        setOrig((o) => (o ? { ...o, pinned: saved.pinned, updated: saved.updated } : o));
      }
      load();
    } catch (e) {
      toast("error", String(e));
    }
  };
  const remove = async (n: Note) => {
    if (!(await confirm({ title: "Borrar la nota", body: `«${n.title || n.text.slice(0, 40)}» se borra del cuaderno.`, confirmLabel: "Borrar", danger: true }))) return;
    try {
      await notesApi.remove(n.id);
      setEdit(null);
    } catch (e) {
      // Si no se pudo borrar, el editor sigue abierto con la nota.
      toast("error", String(e));
    }
    load();
  };
  const blank: Note = { id: "", title: "", text: "", created: 0, updated: 0, pinned: false, images: [], remindAt: null, remindRepeat: null };
  const fromTemplate = (t: NoteTemplate) => {
    setTplOpen(false);
    void open({ ...blank, title: t.title, text: t.text });
  };
  const saveTemplate = () => {
    if (!edit || (!edit.title.trim() && !edit.text.trim())) {
      setTplMsg({ tone: "warn", text: "Escribe un título o un texto para guardarlo como plantilla." });
      return;
    }
    saveUserTemplate(edit.title, edit.text).then(
      (l) => {
        setUserTpl(l);
        setTplMsg({ tone: "ok", text: "Plantilla guardada: sale en «Desde plantilla»." });
      },
      () => setTplMsg({ tone: "warn", text: "No se pudo guardar la plantilla en este equipo." }),
    );
  };
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 focus-within:border-neon/50">
          <Search size={14} className="text-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en las notas y en sus capturas…" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-mute" />
        </label>
        <Button onClick={() => void open(blank)}>
          <Plus size={14} /> Nota nueva
        </Button>
        <div className="relative">
          <Button kind="secondary" onClick={() => setTplOpen((v) => !v)}>
            <FileText size={14} /> Desde plantilla
          </Button>
          {tplOpen && (
            <div className="absolute right-0 top-full z-20 mt-1 w-64 rounded-xl border border-line bg-panel p-1 shadow-elev-1">
              {[...BUILTIN_TEMPLATES, ...userTpl].map((t) => (
                <div key={t.id} className="flex items-center rounded-md hover:bg-void/60">
                  <button type="button" className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm text-ink" onClick={() => fromTemplate(t)}>
                    {t.title}
                  </button>
                  {!t.builtin && (
                    <button type="button" title="Borrar la plantilla" aria-label={`Borrar la plantilla ${t.title}`} className="shrink-0 px-2 text-mute hover:text-bad" onClick={() => void deleteUserTemplate(t.id).then(setUserTpl, () => setTplMsg({ tone: "warn", text: "No se pudo borrar la plantilla." }))}>
                      <X size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {locked && (
        <Notice tone="warn" className="mb-3" where="Notas">
          Las notas están cifradas y bloqueadas: desbloquea AdminOps con tu PIN o contraseña (o con la clave de rescate, en Ajustes → Seguridad) para verlas y editarlas. Los avisos siguen sonando.
        </Notice>
      )}
      {edit && (
        <div className="mb-4 rounded-xl border border-neon/40 bg-panel p-3">
          <input value={edit.title} onChange={(e) => setEditState({ ...edit, title: e.target.value })} placeholder="Título (opcional)" className="mb-2 w-full rounded-md border border-line bg-void/60 px-3 py-2 text-sm font-medium text-ink outline-none focus:border-neon/50" />
          <textarea autoFocus value={edit.text} onChange={(e) => setEditState({ ...edit, text: e.target.value })} onPaste={pasteImage} placeholder="Escribe… «[ ] algo» hace una casilla; Ctrl+V pega una captura." className="h-40 w-full resize-y rounded-md border border-line bg-void/60 px-3 py-2 text-sm text-ink outline-none focus:border-neon/50" />
          {(edit.images ?? []).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {(edit.images ?? []).map((src, i) => (
                <div key={i} className="group/img relative">
                  <NoteImage src={src} alt={`Imagen ${i + 1} de la nota`} className="h-20 w-auto max-w-40 rounded-md border border-line object-cover" />
                  <button
                    type="button"
                    aria-label={`Quitar la imagen ${i + 1}`}
                    className="absolute -right-1.5 -top-1.5 rounded-full border border-line bg-panel px-1 text-[11px] text-mute hover:text-bad"
                    onClick={() => setEditState({ ...edit, images: (edit.images ?? []).filter((_, j) => j !== i) })}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-dim">
            <span>Avisarme:</span>
            {remindOptions().map((o) => (
              <Button key={o.label} size="sm" kind={edit.remindAt === o.at ? "primary" : "secondary"} onClick={() => setEditState({ ...edit, remindAt: o.at })}>
                {o.label}
              </Button>
            ))}
            {edit.remindAt ? (
              <>
                <span className="text-warn">⏰ {fmtReminder(edit.remindAt, edit.remindRepeat)}</span>
                <Button size="sm" kind="ghost" onClick={() => setEditState({ ...edit, remindAt: null, remindRepeat: null })}>
                  <BellOff size={12} /> Quitar aviso
                </Button>
                <span className="ml-2">Repetir:</span>
                {repeatOptions(edit.remindAt).map((o) => (
                  <Button key={o.label} size="sm" kind={(edit.remindRepeat ?? null) === o.value ? "primary" : "secondary"} onClick={() => setEditState({ ...edit, remindRepeat: o.value })}>
                    {o.label}
                  </Button>
                ))}
              </>
            ) : null}
          </div>
          {tplMsg && (
            <Notice tone={tplMsg.tone} className="mt-2" where="Notas">
              {tplMsg.text}
            </Notice>
          )}
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" onClick={() => void save(edit, true)}>
              Guardar
            </Button>
            <Button size="sm" kind="ghost" onClick={() => void open(null)}>
              Cancelar
            </Button>
            <Button size="sm" kind="ghost" onClick={saveTemplate}>
              Guardar como plantilla
            </Button>
            {edit.id && (
              <button type="button" className="ml-auto flex items-center gap-1 text-xs text-bad hover:underline" onClick={() => void remove(edit)}>
                <Trash2 size={12} /> Borrar
              </button>
            )}
          </div>
        </div>
      )}
      {notes && notes.length === 0 && !edit ? (
        <EmptyState icon={<StickyNote size={22} />} title="Aún no hay notas">
          Apunta con «Notas» en la barra de uso rápido o con Ctrl+Alt+N, o pulsa «Nota nueva».
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map(({ n, hit }) => (
            <article key={n.id} className={`group flex cursor-pointer flex-col rounded-xl border bg-panel p-3 shadow-elev-1 transition-colors hover:border-neon/50 ${n.pinned ? "border-warn/50" : "border-line"}`} onClick={() => void open(n)}>
              <div className="flex items-start gap-2">
                <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{n.title || n.text.split("\n")[0] || "Nota"}</h3>
                <button
                  type="button"
                  title={n.pinned ? "Quitar de arriba" : "Fijar arriba"}
                  className={`shrink-0 ${n.pinned ? "text-warn" : "text-mute opacity-0 group-hover:opacity-100"} hover:text-ink`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void save({ ...n, pinned: !n.pinned }, false);
                  }}
                >
                  <Pin size={13} />
                </button>
              </div>
              {hit ? <CaptureHit hit={hit} /> : (n.images ?? []).length > 0 && <NoteImage src={n.images[0]} className="mt-2 h-24 w-full rounded-md border border-line object-cover" />}
              <NoteBody text={n.title ? n.text : n.text.split("\n").slice(1).join("\n")} onToggle={(line) => {
                  const next = { ...n, text: toggleCheck(n.text, n.title ? line : line + 1) };
                  // Al momento en la lista: la siguiente casilla parte de esta, sin esperar al guardado.
                  setNotes((l) => l?.map((x) => (x.id === n.id ? next : x)) ?? l);
                  void save(next, false);
                }} />
              {(() => {
                const c = checkCount(n.text);
                return c.total > 0 ? <span className={`mt-1 text-[11px] ${c.done === c.total ? "text-ok" : "text-mute"}`}>{c.done} de {c.total} hechas</span> : null;
              })()}
              {n.remindAt ? <span className="mt-1 text-[11px] text-warn">⏰ {fmtReminder(n.remindAt, n.remindRepeat)}</span> : null}
              <span className="mt-auto pt-2 text-[11px] text-mute">{fmt(n.updated)}</span>
            </article>
          ))}
        </div>
      )}
      {dialog}
    </div>
  );
}
