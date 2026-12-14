import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FilePlus2, FileText, Plus, SearchX } from "lucide-react";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { api } from "@/lib/api";
import { fmtCurr } from "@/lib/utils";
import { isExpiringSoon } from "@/lib/attention";

interface QuotationItem {
  id: string;
  nf_number: string;
  destination_city: string;
  destination_state: string;
  weight: number;
  cargo_value: number;
  status: string;
  results_count: number;
  best_value: number | null;
  valid_until: string;
  created_at: string;
}

type StatusFilter = "all" | "vencendo" | "VALIDA" | "CONTRATADA" | "CANCELADA" | "EXPIRADA";

const STATUS_VALUES: StatusFilter[] = [
  "all",
  "vencendo",
  "VALIDA",
  "CONTRATADA",
  "CANCELADA",
  "EXPIRADA",
];

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "vencendo", label: "Vencendo" },
  { value: "VALIDA", label: "Válidas" },
  { value: "CONTRATADA", label: "Contratadas" },
  { value: "EXPIRADA", label: "Expiradas" },
  { value: "CANCELADA", label: "Canceladas" },
];

/** "2026-12-20" → "20/12/2026". Outros formatos passam como vieram. */
function fmtDay(value: string | null | undefined) {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}

const columns: Column<QuotationItem>[] = [
  {
    id: "nf",
    header: "NF",
    cell: (c) => <span className="font-medium">{c.nf_number}</span>,
    sortValue: (c) => c.nf_number,
  },
  {
    id: "destino",
    header: "Destino",
    cell: (c) => (
      <span className="text-muted-foreground">
        {c.destination_city}/{c.destination_state}
      </span>
    ),
    sortValue: (c) => c.destination_city,
  },
  {
    id: "peso",
    header: "Peso",
    align: "right",
    cell: (c) => `${c.weight.toLocaleString("pt-BR")} kg`,
    sortValue: (c) => c.weight,
  },
  {
    id: "valor",
    header: "Valor merc.",
    align: "right",
    cell: (c) => fmtCurr(c.cargo_value),
    sortValue: (c) => c.cargo_value,
    mobile: "hidden",
  },
  {
    id: "status",
    header: "Status",
    cell: (c) => <StatusBadge status={c.status} />,
    sortValue: (c) => c.status,
    mobile: "trailing",
  },
  {
    id: "melhor",
    header: "Melhor valor",
    align: "right",
    cell: (c) =>
      c.best_value ? (
        <span className="font-medium">{fmtCurr(c.best_value)}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
    sortValue: (c) => c.best_value,
  },
  {
    id: "resultados",
    header: "Ofertas",
    align: "right",
    cell: (c) => (
      <span className="text-muted-foreground">
        {c.results_count} {c.results_count === 1 ? "transp." : "transps."}
      </span>
    ),
    sortValue: (c) => c.results_count,
    mobile: "hidden",
  },
  {
    id: "validade",
    header: "Validade",
    cell: (c) => <span className="num text-muted-foreground">{fmtDay(c.valid_until)}</span>,
    sortValue: (c) => c.valid_until,
  },
];

export const Route = createFileRoute("/cotacoes/")({
  head: () => ({ meta: [{ title: "Cotações · InterlinkedLog" }] }),
  component: CotacoesPage,
  // ?status=vencendo vem do Painel ("Pede atenção").
  validateSearch: (s: Record<string, unknown>): { status?: StatusFilter } =>
    STATUS_VALUES.includes(s.status as StatusFilter) ? { status: s.status as StatusFilter } : {},
});

function CotacoesPage() {
  const [search, setSearch] = useState("");
  const initial = Route.useSearch();
  const [status, setStatus] = useState<StatusFilter>(initial.status ?? "all");
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ["quotations", status, search],
    queryFn: () => {
      const params = new URLSearchParams();
      // "Vencendo" é um recorte das válidas, feito aqui com a mesma regra do Painel.
      if (status === "vencendo") params.set("status", "VALIDA");
      else if (status !== "all") params.set("status", status);
      if (search) params.set("search", search);
      const qs = params.toString();
      return api
        .get<{ data: QuotationItem[] }>(`/quotations${qs ? `?${qs}` : ""}`)
        .then((r) => (status === "vencendo" ? r.data.filter((q) => isExpiringSoon(q)) : r.data));
    },
    // Ao trocar o filtro, a lista anterior fica na tela até a nova chegar.
    placeholderData: keepPreviousData,
  });

  const filtered = search !== "" || status !== "all";

  return (
    <div>
      <PageHeader
        title="Cotações"
        subtitle="Compare ofertas das transportadoras e contrate a melhor."
        actions={
          <Button asChild>
            <Link to="/cotacoes/nova">
              <Plus />
              Nova cotação
            </Link>
          </Button>
        }
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              debounceMs={250}
              placeholder="Buscar por NF ou cidade"
            />
            <FilterChips
              label="Filtrar por status"
              options={STATUS_OPTIONS}
              value={status}
              onChange={setStatus}
            />
          </>
        }
      />

      <DataTable
        data={data}
        columns={columns}
        rowKey={(c) => c.id}
        loading={isLoading}
        caption="Cotações"
        onRowClick={(c) => navigate({ to: "/cotacoes/resultado", search: { id: c.id } })}
        rowActionLabel={(c) => `Abrir cotação da NF ${c.nf_number}`}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhuma cotação com esses filtros"
              description="Tente outro número de NF ou cidade, ou veja todas as cotações."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setStatus("all");
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={FileText}
              title="Nenhuma cotação ainda"
              description="Envie o XML da nota fiscal ou preencha os dados da carga para comparar fretes."
              action={
                <Button asChild size="sm">
                  <Link to="/cotacoes/nova">
                    <FilePlus2 />
                    Criar primeira cotação
                  </Link>
                </Button>
              }
            />
          )
        }
      />
    </div>
  );
}
