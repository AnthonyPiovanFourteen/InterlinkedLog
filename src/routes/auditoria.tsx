import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SearchX, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { entityLabel } from "@/lib/audit";
import { AuditDetailPanel } from "@/features/auditoria/AuditDetailPanel";

interface AuditItem {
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

const columns: Column<AuditItem>[] = [
  {
    id: "data",
    header: "Data",
    cell: (i) => (
      <span className="num whitespace-nowrap text-muted-foreground">{fmtDate(i.created_at)}</span>
    ),
    sortValue: (i) => i.created_at,
    className: "w-32",
  },
  {
    id: "usuario",
    header: "Usuário",
    cell: (i) => <span className="font-medium">{i.user_name}</span>,
    sortValue: (i) => i.user_name,
    mobile: "title",
  },
  {
    id: "modulo",
    header: "Módulo",
    cell: (i) => (
      <span className="inline-flex rounded-md border bg-surface-sunken px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">
        {i.module}
      </span>
    ),
    sortValue: (i) => i.module,
    mobile: "trailing",
  },
  { id: "acao", header: "Ação", cell: (i) => i.action, sortValue: (i) => i.action },
  {
    id: "entidade",
    header: "Entidade",
    cell: (i) => <span className="text-muted-foreground">{entityLabel(i.entity_type)}</span>,
    sortValue: (i) => i.entity_type,
  },
];

export const Route = createFileRoute("/auditoria")({
  head: () => ({ meta: [{ title: "Auditoria · InterlinkedLog" }] }),
  component: AuditoriaPage,
});

function AuditoriaPage() {
  const [filter, setFilter] = useState("");
  const [module, setModule] = useState("all");
  const [selected, setSelected] = useState<AuditItem | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["audit-logs"],
    queryFn: async () => {
      try {
        const res = await api.get<{ data: AuditItem[] }>("/audit-logs");
        return Array.isArray(res?.data) ? res.data : [];
      } catch {
        return [];
      }
    },
  });

  // Os módulos com mais registros viram atalhos de filtro.
  const moduleOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of data ?? []) counts.set(i.module, (counts.get(i.module) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return [
      { value: "all", label: "Todos", count: data?.length ?? 0 },
      ...top.map(([m, n]) => ({ value: m, label: m, count: n })),
    ];
  }, [data]);

  const items = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (data ?? []).filter(
      (i) =>
        (module === "all" || i.module === module) &&
        (!q ||
          i.user_name?.toLowerCase().includes(q) ||
          i.module?.toLowerCase().includes(q) ||
          i.action?.toLowerCase().includes(q) ||
          entityLabel(i.entity_type).toLowerCase().includes(q)),
    );
  }, [data, filter, module]);

  const filtered = filter !== "" || module !== "all";

  return (
    <div>
      <PageHeader
        title="Auditoria"
        subtitle="Trilha de alterações sensíveis nos dados."
        toolbar={
          <>
            <SearchInput
              value={filter}
              onChange={setFilter}
              placeholder="Buscar usuário, ação ou entidade"
            />
            {moduleOptions.length > 2 && (
              <FilterChips
                label="Filtrar por módulo"
                options={moduleOptions}
                value={module}
                onChange={setModule}
              />
            )}
          </>
        }
      />

      <DataTable
        data={items}
        columns={columns}
        rowKey={(i) => i.id}
        loading={isLoading}
        caption="Registros de auditoria"
        initialSort={{ id: "data", dir: "desc" }}
        pageSize={25}
        onRowClick={setSelected}
        rowActionLabel={(i) => `Ver alteração de ${i.user_name} em ${i.module}`}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhum registro com esses filtros"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilter("");
                    setModule("all");
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="Nenhuma alteração registrada"
              description="Edições de transportadoras, tabelas de frete, faturas e usuários aparecem aqui."
            />
          )
        }
      />
      <AuditDetailPanel item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
