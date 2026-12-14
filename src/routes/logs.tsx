import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ScrollText, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/utils";

interface LogItem {
  id: string;
  created_at: string;
  level: string;
  event: string;
  message: string;
}

type LevelFilter = "all" | "ERROR" | "WARNING" | "INFO";

const columns: Column<LogItem>[] = [
  {
    id: "data",
    header: "Data",
    cell: (l) => (
      <span className="num whitespace-nowrap text-muted-foreground">{fmtDate(l.created_at)}</span>
    ),
    sortValue: (l) => l.created_at,
    className: "w-32",
  },
  {
    id: "nivel",
    header: "Nível",
    cell: (l) => <StatusBadge status={l.level} />,
    sortValue: (l) => l.level,
    className: "w-28",
    mobile: "trailing",
  },
  {
    id: "evento",
    header: "Evento",
    cell: (l) => <span className="font-medium">{l.event}</span>,
    sortValue: (l) => l.event,
    mobile: "title",
  },
  {
    id: "mensagem",
    header: "Mensagem",
    cell: (l) => (
      <span className="block max-w-[480px] truncate text-muted-foreground" title={l.message}>
        {l.message}
      </span>
    ),
  },
];

export const Route = createFileRoute("/logs")({
  head: () => ({ meta: [{ title: "Logs · InterlinkedLog" }] }),
  component: LogsPage,
});

function LogsPage() {
  const [level, setLevel] = useState<LevelFilter>("all");
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["system-logs"],
    queryFn: async () => {
      try {
        const res = await api.get<{ data: LogItem[] }>("/system-logs");
        return Array.isArray(res?.data) ? res.data : [];
      } catch {
        return [];
      }
    },
  });

  const all = data ?? [];
  const count = (lv: string) => all.filter((l) => l.level === lv).length;

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (l) =>
        (level === "all" || l.level === level) &&
        (!q || l.event?.toLowerCase().includes(q) || l.message?.toLowerCase().includes(q)),
    );
  }, [all, level, search]);

  const filtered = level !== "all" || search !== "";

  return (
    <div>
      <PageHeader
        title="Logs"
        subtitle="Eventos do sistema e atividade dos usuários."
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar evento ou mensagem"
            />
            <FilterChips
              label="Filtrar por nível"
              value={level}
              onChange={setLevel}
              options={[
                { value: "all", label: "Todos", count: all.length },
                { value: "ERROR", label: "Erros", count: count("ERROR") },
                { value: "WARNING", label: "Alertas", count: count("WARNING") },
                { value: "INFO", label: "Info", count: count("INFO") },
              ]}
            />
          </>
        }
      />

      <DataTable
        data={items}
        columns={columns}
        rowKey={(l) => l.id}
        loading={isLoading}
        caption="Logs do sistema"
        initialSort={{ id: "data", dir: "desc" }}
        pageSize={25}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhum evento com esses filtros"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setLevel("all");
                    setSearch("");
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={ScrollText}
              title="Nenhum evento registrado"
              description="Logins, importações e integrações com transportadoras aparecem aqui."
            />
          )
        }
      />
    </div>
  );
}
