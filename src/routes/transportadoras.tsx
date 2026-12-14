import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, PlugZap, SearchX, Truck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import {
  fold,
  type CarrierForm,
  type CarrierItem,
  type CredentialItem,
  type FreightTableItem,
  type GatewayInfo,
} from "@/features/transportadoras/types";
import { CarrierCreatePanel } from "@/features/transportadoras/CarrierCreatePanel";
import { CarrierDetailPanel } from "@/features/transportadoras/CarrierDetailPanel";
import { ConnectDialog } from "@/features/transportadoras/ConnectDialog";

type Filter = "all" | "integradas" | "sem-tabela" | "sem-cnpj" | "inativas";

export const Route = createFileRoute("/transportadoras")({
  head: () => ({ meta: [{ title: "Transportadoras · InterlinkedLog" }] }),
  component: TransportadorasPage,
});

function TransportadorasPage() {
  const { isAdmin } = useAuth();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [touchedId, setTouchedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [connecting, setConnecting] = useState<CarrierItem | null>(null);
  const [editPreset, setEditPreset] = useState<Partial<CarrierForm> | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["carriers"],
    queryFn: () => api.get<{ data: CarrierItem[] }>("/carriers").then((r) => r.data),
  });
  const { data: gateways } = useQuery({
    queryKey: ["carrier-gateways"],
    queryFn: () =>
      api.get<{ data: GatewayInfo[] }>("/carrier-credentials/gateways").then((r) => r.data),
  });
  const { data: credentials } = useQuery({
    queryKey: ["carrier-credentials"],
    queryFn: () => api.get<{ data: CredentialItem[] }>("/carrier-credentials").then((r) => r.data),
  });
  const { data: freightTables } = useQuery({
    queryKey: ["freight-tables"],
    queryFn: () => api.get<{ data: FreightTableItem[] }>("/freight-tables").then((r) => r.data),
  });

  const all = data ?? [];
  const tablesBy = useMemo(() => {
    const m = new Map<string, FreightTableItem[]>();
    for (const t of freightTables ?? []) m.set(t.carrier_id, [...(m.get(t.carrier_id) ?? []), t]);
    return m;
  }, [freightTables]);

  const matches = (c: CarrierItem, f: Filter) =>
    f === "all" ||
    (f === "integradas" && c.integrated) ||
    (f === "sem-tabela" && !c.integrated && !tablesBy.get(c.id)?.length) ||
    (f === "sem-cnpj" && !c.cnpj) ||
    (f === "inativas" && c.status !== "Ativa");

  const carriers = all.filter((c) => {
    if (!matches(c, filter)) return false;
    const term = fold(search.trim());
    if (!term) return true;
    const digits = search.replace(/\D/g, "");
    return (
      fold(c.name).includes(term) ||
      fold(c.legal_name ?? "").includes(term) ||
      (digits.length >= 3 && c.cnpj.replace(/\D/g, "").includes(digits))
    );
  });
  const count = (f: Filter) => all.filter((c) => matches(c, f)).length;

  const selected = all.find((c) => c.id === selectedId) ?? null;

  const columns: Column<CarrierItem>[] = [
    {
      id: "nome",
      header: "Transportadora",
      cell: (c) => (
        <span className="block min-w-0">
          <span className="block font-medium">{c.name}</span>
          {c.legal_name && c.legal_name !== c.name && (
            <span className="block truncate text-xs text-muted-foreground">{c.legal_name}</span>
          )}
        </span>
      ),
      sortValue: (c) => c.name,
    },
    {
      id: "cnpj",
      header: "CNPJ",
      cell: (c) =>
        c.cnpj ? (
          <span className="num text-muted-foreground">{c.cnpj}</span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-warning-foreground dark:text-warning">
            <TriangleAlert className="h-3.5 w-3.5" /> Pendente
          </span>
        ),
      sortValue: (c) => c.cnpj || null,
    },
    {
      id: "matriz",
      header: "Matriz",
      cell: (c) => (
        <span className="text-muted-foreground">
          {c.origin_city}/{c.origin_state}
        </span>
      ),
      sortValue: (c) => c.origin_city,
    },
    {
      id: "cotacao",
      header: "Cota por",
      cell: (c) => {
        const n = tablesBy.get(c.id)?.length ?? 0;
        return c.integrated ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
            <PlugZap className="h-3.5 w-3.5" /> API
          </span>
        ) : n > 0 ? (
          <span className="text-xs">
            {n} {n === 1 ? "tabela" : "tabelas"}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">
            {c.gateway ? "API disponível" : "—"}
          </span>
        );
      },
      sortValue: (c) => (c.integrated ? 0 : tablesBy.get(c.id)?.length ? 1 : 2),
    },
    {
      id: "status",
      header: "Status",
      cell: (c) => <StatusBadge status={c.status} />,
      sortValue: (c) => c.status,
      mobile: "trailing",
    },
  ];

  const filtered = search !== "" || filter !== "all";

  return (
    <div>
      <PageHeader
        title="Transportadoras"
        subtitle="Cadastro único, compartilhado por todas as empresas. Tabelas de frete e integrações são da sua empresa."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus /> Nova transportadora
          </Button>
        }
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar nome, razão social ou CNPJ"
            />
            <FilterChips
              label="Filtrar transportadoras"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "Todas", count: all.length },
                { value: "integradas", label: "Com API", count: count("integradas") },
                { value: "sem-tabela", label: "Sem tabela", count: count("sem-tabela") },
                ...(count("sem-cnpj") > 0
                  ? [
                      {
                        value: "sem-cnpj" as const,
                        label: "CNPJ pendente",
                        count: count("sem-cnpj"),
                      },
                    ]
                  : []),
                { value: "inativas", label: "Inativas", count: count("inativas") },
              ]}
            />
          </>
        }
      />

      <DataTable
        data={carriers}
        columns={columns}
        rowKey={(c) => c.id}
        loading={isLoading}
        caption="Transportadoras"
        initialSort={{ id: "nome", dir: "asc" }}
        highlightKey={touchedId}
        onRowClick={(c) => {
          setEditPreset(null);
          setSelectedId(c.id);
        }}
        rowActionLabel={(c) => `Abrir ${c.name}`}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhuma transportadora com esses filtros"
              description="Não achou? Cadastre pelo CNPJ: se ela já existir no cadastro único, aparece na hora."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Truck}
              title="Nenhuma transportadora ainda"
              description="Cadastre pelo CNPJ e envie a tabela de frete para começar a cotar."
              action={
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus /> Nova transportadora
                </Button>
              }
            />
          )
        }
      />

      <CarrierCreatePanel
        open={createOpen}
        onOpenChange={setCreateOpen}
        carriers={all}
        onShowExisting={(id) => {
          setFilter("all");
          setSearch("");
          setEditPreset(null);
          setSelectedId(id);
        }}
        onCompleteExisting={(c, cnpj, legalName) => {
          setEditPreset({ cnpj, legal_name: c.legal_name || legalName });
          setSelectedId(c.id);
        }}
        onCreated={(id) => {
          setTouchedId(id);
          setFilter("all");
        }}
      />

      <CarrierDetailPanel
        carrier={selected}
        isAdmin={isAdmin}
        tables={selected ? (tablesBy.get(selected.id) ?? []) : []}
        credential={credentials?.find((c) => c.carrier_id === selected?.id)}
        editPreset={editPreset}
        onClose={() => {
          setSelectedId(null);
          setEditPreset(null);
        }}
        onConnect={setConnecting}
        onChanged={setTouchedId}
      />

      <ConnectDialog carrier={connecting} gateways={gateways} onClose={() => setConnecting(null)} />
    </div>
  );
}
