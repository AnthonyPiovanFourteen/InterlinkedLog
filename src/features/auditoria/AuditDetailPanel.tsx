import { useRef } from "react";
import { ArrowRight } from "lucide-react";
import { cn, fmtDate } from "@/lib/utils";
import {
  diffAuditValues,
  entityLabel,
  fieldLabel,
  formatAuditValue,
  parseAuditValues,
  type DiffKind,
} from "@/lib/audit";
import { DetailPanel, DetailRow } from "@/shared/components/organisms/DetailPanel";
import { CopyButton } from "@/shared/components/atoms/CopyButton";

export interface AuditDetail {
  id: string;
  created_at: string;
  user_name: string;
  module: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  old_values: unknown;
  new_values: unknown;
}

const kindLabel: Record<DiffKind, string> = {
  changed: "alterado",
  added: "novo",
  removed: "removido",
  same: "sem mudança",
};

/** O que mudou, campo a campo: valor antigo riscado, valor novo em destaque. */
export function AuditDetailPanel({
  item: current,
  onClose,
}: {
  item: AuditDetail | null;
  onClose: () => void;
}) {
  const last = useRef(current);
  if (current) last.current = current;
  const item = current ?? last.current;

  const before = item ? parseAuditValues(item.old_values) : null;
  const after = item ? parseAuditValues(item.new_values) : null;
  const rows = diffAuditValues(before, after);
  const changed = rows.filter((r) => r.kind !== "same").length;

  return (
    <DetailPanel
      open={!!current}
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={item ? `${item.module} · ${item.action}` : ""}
      description={
        item && `${item.user_name} em ${fmtDate(item.created_at)} ${item.created_at.slice(11, 16)}`
      }
    >
      {item && (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-4">
            <DetailRow label="Entidade">{entityLabel(item.entity_type)}</DetailRow>
            <DetailRow label="Identificador">
              {item.entity_id ? (
                <span className="flex items-center gap-1">
                  <span className="truncate font-mono text-xs">{item.entity_id}</span>
                  <CopyButton value={item.entity_id} className="h-6 w-6" />
                </span>
              ) : (
                "—"
              )}
            </DetailRow>
          </dl>

          <section className="space-y-2">
            <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
              {before
                ? `${changed} ${changed === 1 ? "campo alterado" : "campos alterados"}`
                : "Valores registrados"}
            </h3>
            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum valor registrado nesta ação.</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {rows.map((r) => (
                  <li
                    key={r.key}
                    className={cn(
                      "grid gap-1 px-3 py-2.5 sm:grid-cols-[9rem_1fr]",
                      r.kind === "same" && "opacity-60",
                    )}
                  >
                    <div className="text-xs">
                      <p className="font-medium">{fieldLabel(r.key)}</p>
                      {before && (
                        <p
                          className={cn(
                            "text-2xs",
                            r.kind === "changed" && "text-warning-foreground dark:text-warning",
                            r.kind === "added" && "text-success",
                            r.kind === "removed" && "text-destructive",
                            r.kind === "same" && "text-muted-foreground",
                          )}
                        >
                          {kindLabel[r.kind]}
                        </p>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                      {before && r.kind !== "added" && r.kind !== "same" && (
                        <>
                          <span className="break-all rounded bg-destructive/8 px-1.5 py-0.5 text-muted-foreground line-through decoration-destructive/40">
                            {formatAuditValue(r.before)}
                          </span>
                          {r.kind === "changed" && (
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          )}
                        </>
                      )}
                      {r.kind !== "removed" && (
                        <span
                          className={cn(
                            "break-all rounded px-1.5 py-0.5",
                            before && r.kind !== "same" ? "bg-success/10 font-medium" : "",
                          )}
                        >
                          {formatAuditValue(r.after)}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </DetailPanel>
  );
}
