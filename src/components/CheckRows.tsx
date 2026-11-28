// Una línea por comprobación, con su resultado y, si falla, su arreglo. La comparten «Carpeta compartida» y «Hora del equipo».
import { CheckCircle2, CircleAlert, Info, Minus, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import type { CheckLevel } from "../lib/api";
import { Button } from "./ui";

const LOOK: Record<CheckLevel, { Icon: typeof Info; tone: string }> = {
  ok: { Icon: CheckCircle2, tone: "text-ok" },
  warn: { Icon: CircleAlert, tone: "text-warn" },
  bad: { Icon: XCircle, tone: "text-bad" },
  info: { Icon: Info, tone: "text-mute" },
  skip: { Icon: Minus, tone: "text-mute" },
};

export interface CheckRow {
  id: string;
  level: CheckLevel;
  title: string;
  text: string;
  fix: { id: string; label: string } | null;
}

export function CheckRows({ rows, busy, onFix, extra }: { rows: CheckRow[]; busy: boolean; onFix: (id: string) => void; extra?: (row: CheckRow) => ReactNode }) {
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const { Icon, tone } = LOOK[r.level];
        return (
          <li key={r.id} className="flex items-start gap-2.5 rounded-lg border border-line px-3 py-2">
            <Icon size={15} className={`mt-0.5 shrink-0 ${tone}`} aria-label={r.level === "ok" ? "Bien" : r.level === "bad" ? "Falla" : r.level === "warn" ? "Aviso" : "Sin resultado"} />
            <div className="min-w-0 flex-1">
              <div className="text-sm text-ink">{r.title}</div>
              <p className="mt-0.5 text-xs leading-relaxed text-dim">{r.text}</p>
              {extra?.(r)}
              {r.fix && (
                <div className="mt-2">
                  <Button kind="ghost" size="sm" disabled={busy} onClick={() => onFix(r.fix!.id)}>
                    {r.fix.label}
                  </Button>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
