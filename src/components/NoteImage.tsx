import { useEffect, useState } from "react";
import { notesApi } from "../lib/api/notebook";

/** Imágenes ya pedidas al equipo (por su referencia): cambiar de nota o de lista no las vuelve a leer. */
const cache = new Map<string, string>();

/**
 * Una imagen de una nota. En disco las imágenes van como `img:<hash>.<ext>` (archivos aparte); las que se acaban de
 * pegar y aún no se han guardado siguen siendo un `data:` URL y se enseñan tal cual.
 */
export function NoteImage({ src, alt = "", className }: { src: string; alt?: string; className?: string }) {
  const isRef = src.startsWith("img:");
  const [url, setUrl] = useState<string | null>(isRef ? (cache.get(src) ?? null) : src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isRef) {
      setUrl(src);
      setFailed(false);
      return;
    }
    const hit = cache.get(src);
    if (hit) {
      setUrl(hit);
      setFailed(false);
      return;
    }
    let alive = true;
    setUrl(null);
    setFailed(false);
    notesApi
      .image(src)
      .then((u) => {
        cache.set(src, u);
        if (alive) setUrl(u);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [src, isRef]);

  if (failed) {
    return (
      <span className={`flex items-center justify-center bg-panel-2 px-2 text-center text-[11px] text-mute ${className ?? ""}`} role="img" aria-label={alt || "Imagen no disponible"}>
        Imagen no disponible
      </span>
    );
  }
  if (!url) return <span className={`block animate-pulse bg-panel-2 ${className ?? ""}`} aria-hidden />;
  return <img src={url} alt={alt} className={className} />;
}
