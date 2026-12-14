import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { spring } from "@/shared/motion";

export interface Column<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Valor usado para ordenar. Sem ele, a coluna não é ordenável. */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: "left" | "right";
  /** Largura/estilo da célula (header e corpo). */
  className?: string;
  /**
   * Papel no cartão do celular:
   *  - "title": linha principal do cartão (padrão: a primeira coluna);
   *  - "trailing": canto direito do título (status, valor);
   *  - "hidden": não aparece no celular.
   *  Sem nada, vira um par rótulo/valor no corpo do cartão.
   */
  mobile?: "title" | "trailing" | "hidden";
}

type SortState = { id: string; dir: "asc" | "desc" } | null;

interface DataTableProps<T> {
  data: T[] | undefined;
  columns: Column<T>[];
  rowKey: (row: T) => string;
  loading?: boolean;
  onRowClick?: (row: T) => void;
  /** Rótulo acessível da ação do clique na linha (ex.: "Abrir cotação"). */
  rowActionLabel?: (row: T) => string;
  /** O que mostrar quando não há linhas (normalmente um <EmptyState />). */
  empty: ReactNode;
  initialSort?: SortState;
  /** Paginação no cliente. 0 desliga. */
  pageSize?: number;
  /** Linha recém-criada/editada: ganha um realce que some em ~1,5s. */
  highlightKey?: string | null;
  caption?: string;
  className?: string;
}

function compare(a: unknown, b: unknown) {
  if (a == null && b == null) return 0;
  if (a == null) return 1; // vazios sempre no fim
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "pt-BR", { numeric: true, sensitivity: "base" });
}

const SKELETON_ROWS = 6;

export function DataTable<T>({
  data,
  columns,
  rowKey,
  loading,
  onRowClick,
  rowActionLabel,
  empty,
  initialSort = null,
  pageSize = 20,
  highlightKey,
  caption,
  className,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState>(initialSort);
  const [page, setPage] = useState(0);

  const sorted = useMemo(() => {
    const rows = data ?? [];
    if (!sort) return rows;
    const col = columns.find((c) => c.id === sort.id);
    if (!col?.sortValue) return rows;
    const get = col.sortValue;
    const out = [...rows].sort((a, b) => compare(get(a), get(b)));
    return sort.dir === "desc" ? out.reverse() : out;
  }, [data, sort, columns]);

  const total = sorted.length;
  const pages = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;

  // Filtro mudou e a página atual deixou de existir: volta para a primeira.
  useEffect(() => {
    if (page > pages - 1) setPage(0);
  }, [page, pages]);

  const visible = pageSize > 0 ? sorted.slice(page * pageSize, (page + 1) * pageSize) : sorted;

  const toggleSort = (id: string) =>
    setSort((s) =>
      s?.id !== id ? { id, dir: "asc" } : s.dir === "asc" ? { id, dir: "desc" } : null,
    );

  const titleCol = columns.find((c) => c.mobile === "title") ?? columns[0];
  const trailingCols = columns.filter((c) => c.mobile === "trailing");
  const bodyCols = columns.filter((c) => c !== titleCol && !c.mobile);

  const isEmpty = !loading && total === 0;

  return (
    <Card className={cn("overflow-hidden border-border/70 shadow-none", className)}>
      {isEmpty ? (
        empty
      ) : (
        <>
          {/* ---------------------------------------------- desktop: tabela */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full caption-bottom text-sm" aria-busy={loading || undefined}>
              {caption && <caption className="sr-only">{caption}</caption>}
              <thead className="border-b bg-surface-sunken/60">
                <tr>
                  {columns.map((c) => {
                    const active = sort?.id === c.id;
                    const sortable = !!c.sortValue;
                    return (
                      <th
                        key={c.id}
                        scope="col"
                        aria-sort={
                          active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined
                        }
                        className={cn(
                          "h-10 whitespace-nowrap px-4 text-left align-middle text-xs font-medium text-muted-foreground",
                          c.align === "right" && "text-right",
                          c.className,
                        )}
                      >
                        {sortable ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(c.id)}
                            className={cn(
                              "group -mx-1.5 inline-flex items-center gap-1 rounded px-1.5 py-1 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                              active && "text-foreground",
                              c.align === "right" && "flex-row-reverse",
                            )}
                          >
                            {c.header}
                            {active ? (
                              sort.dir === "asc" ? (
                                <ArrowUp className="h-3 w-3" />
                              ) : (
                                <ArrowDown className="h-3 w-3" />
                              )
                            ) : (
                              <ChevronsUpDown className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-60" />
                            )}
                          </button>
                        ) : (
                          c.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {loading
                  ? Array.from({ length: SKELETON_ROWS }).map((_, i) => (
                      <tr key={i} className="border-b last:border-0">
                        {columns.map((c, j) => (
                          <td key={c.id} className={cn("px-4 py-3.5", c.className)}>
                            <Skeleton
                              className={cn("h-3.5", c.align === "right" && "ml-auto")}
                              style={{ width: `${45 + ((i * 13 + j * 29) % 45)}%` }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))
                  : visible.map((row) => {
                      const key = rowKey(row);
                      return (
                        <motion.tr
                          key={key}
                          layout="position"
                          transition={spring.gentle}
                          tabIndex={onRowClick ? 0 : undefined}
                          aria-label={onRowClick ? rowActionLabel?.(row) : undefined}
                          onClick={onRowClick ? () => onRowClick(row) : undefined}
                          onKeyDown={
                            onRowClick
                              ? (e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    onRowClick(row);
                                  }
                                }
                              : undefined
                          }
                          className={cn(
                            "border-b transition-colors duration-(--dur-fast) last:border-0",
                            onRowClick &&
                              "cursor-pointer hover:bg-primary-subtle focus-visible:bg-primary-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            highlightKey === key && "animate-row-highlight",
                          )}
                        >
                          {columns.map((c) => (
                            <td
                              key={c.id}
                              className={cn(
                                "px-4 py-3 align-middle",
                                c.align === "right" && "num text-right",
                                c.className,
                              )}
                            >
                              {c.cell(row)}
                            </td>
                          ))}
                        </motion.tr>
                      );
                    })}
              </tbody>
            </table>
          </div>

          {/* -------------------------------------------- celular: cartões */}
          <ul className="divide-y md:hidden" aria-busy={loading || undefined}>
            {loading
              ? Array.from({ length: 4 }).map((_, i) => (
                  <li key={i} className="space-y-2.5 p-4">
                    <div className="flex justify-between">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-4 w-16" />
                    </div>
                    <Skeleton className="h-3 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                  </li>
                ))
              : visible.map((row) => {
                  const key = rowKey(row);
                  const content = (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 font-medium">{titleCol.cell(row)}</div>
                        {trailingCols.length > 0 && (
                          <div className="flex shrink-0 items-center gap-2">
                            {trailingCols.map((c) => (
                              <span key={c.id}>{c.cell(row)}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      {bodyCols.length > 0 && (
                        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                          {bodyCols.map((c) => (
                            <div key={c.id} className="min-w-0">
                              <dt className="text-muted-foreground">{c.header}</dt>
                              <dd className={cn("truncate", c.align === "right" && "num")}>
                                {c.cell(row)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </>
                  );
                  return (
                    <li key={key} className={cn(highlightKey === key && "animate-row-highlight")}>
                      {onRowClick ? (
                        <button
                          type="button"
                          onClick={() => onRowClick(row)}
                          aria-label={rowActionLabel?.(row)}
                          className="block w-full p-4 text-left transition-colors active:bg-primary-subtle focus-visible:bg-primary-subtle focus-visible:outline-none"
                        >
                          {content}
                        </button>
                      ) : (
                        <div className="p-4">{content}</div>
                      )}
                    </li>
                  );
                })}
          </ul>

          {/* ------------------------------------------------- paginação */}
          {!loading && pageSize > 0 && total > pageSize && (
            <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5 text-xs text-muted-foreground">
              <span className="num">
                {page * pageSize + 1}–{Math.min(total, (page + 1) * pageSize)} de {total}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                  aria-label="Página anterior"
                >
                  <ChevronLeft />
                </Button>
                <span className="num px-1">
                  {page + 1} / {pages}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={page >= pages - 1}
                  onClick={() => setPage((p) => p + 1)}
                  aria-label="Próxima página"
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
