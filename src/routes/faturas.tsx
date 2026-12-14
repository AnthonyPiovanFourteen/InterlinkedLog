import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Banknote,
  Lock,
  Paperclip,
  Plus,
  Receipt,
  Scale,
  SearchX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { MetricCard } from "@/shared/components/molecules/MetricCard";
import { FilterChips, SearchInput } from "@/shared/components/molecules/ListToolbar";
import { DataTable, type Column } from "@/shared/components/organisms/DataTable";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { cn, fmtCurr } from "@/lib/utils";
import { isInvoiceOverdue } from "@/lib/invoices";
import type {
  ContractItem,
  Invoice,
  InvoiceForm,
  InvoiceListItem,
  InvoiceSummary,
} from "@/features/faturas/types";
import { blankForm, fmtDay, formFromInvoice } from "@/features/faturas/form";
import { InvoiceFormPanel } from "@/features/faturas/InvoiceFormPanel";
import { InvoiceDetailPanel } from "@/features/faturas/InvoiceDetailPanel";

type StatusFilter =
  | "all"
  | "vencidas"
  | "RECEBIDA"
  | "EM_CONFERENCIA"
  | "APROVADA"
  | "CONTESTADA"
  | "PAGA"
  | "CANCELADA";

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "vencidas", label: "Vencidas" },
  { value: "RECEBIDA", label: "Recebidas" },
  { value: "EM_CONFERENCIA", label: "Em conferência" },
  { value: "APROVADA", label: "Aprovadas" },
  { value: "CONTESTADA", label: "Contestadas" },
  { value: "PAGA", label: "Pagas" },
  { value: "CANCELADA", label: "Canceladas" },
];

const columns: Column<InvoiceListItem>[] = [
  {
    id: "fatura",
    header: "Fatura",
    cell: (i) => (
      <span className="flex items-center gap-1.5 font-medium">
        {i.invoice_number}
        {i.series && (
          <span className="text-xs font-normal text-muted-foreground">/ {i.series}</span>
        )}
        {i.has_attachment && (
          <Paperclip className="h-3.5 w-3.5 text-muted-foreground" aria-label="Com anexo" />
        )}
      </span>
    ),
    sortValue: (i) => i.invoice_number,
  },
  {
    id: "transp",
    header: "Transportadora",
    cell: (i) => i.carrier_name,
    sortValue: (i) => i.carrier_name,
  },
  {
    id: "venc",
    header: "Vencimento",
    cell: (i) => {
      const overdue = isInvoiceOverdue(i);
      return (
        <span className={cn("num", overdue && "font-medium text-destructive")}>
          {fmtDay(i.due_date)}
          {overdue && <span className="ml-1.5 text-2xs uppercase tracking-wider">vencida</span>}
        </span>
      );
    },
    sortValue: (i) => i.due_date,
  },
  {
    id: "cobrado",
    header: "Cobrado",
    align: "right",
    cell: (i) => fmtCurr(i.charged_total),
    sortValue: (i) => i.charged_total,
    mobile: "hidden",
  },
  {
    id: "div",
    header: "Divergência",
    align: "right",
    cell: (i) =>
      i.divergence_total > 0.005 ? (
        <span className="font-medium text-destructive">+{fmtCurr(i.divergence_total)}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
    sortValue: (i) => i.divergence_total,
  },
  {
    id: "saldo",
    header: "Saldo",
    align: "right",
    cell: (i) => <span className="font-medium">{fmtCurr(i.remaining_total)}</span>,
    sortValue: (i) => i.remaining_total,
  },
  {
    id: "status",
    header: "Status",
    cell: (i) => <StatusBadge status={i.status} />,
    sortValue: (i) => i.status,
    mobile: "trailing",
  },
];

export const Route = createFileRoute("/faturas")({
  head: () => ({ meta: [{ title: "Faturas · InterlinkedLog" }] }),
  component: FaturasPage,
});

function FaturasPage() {
  const { isAdmin } = useAuth();
  if (!isAdmin) {
    return (
      <div>
        <PageHeader title="Faturas" subtitle="Contas a pagar de frete." />
        <Card className="border-border/70 shadow-none">
          <EmptyState
            icon={Lock}
            title="Acesso restrito a administradores"
            description="Peça a um administrador da sua empresa para conferir ou pagar faturas."
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/">Voltar ao painel</Link>
              </Button>
            }
          />
        </Card>
      </div>
    );
  }
  return <FaturasContent />;
}

function FaturasContent() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [touchedId, setTouchedId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [form, setForm] = useState<InvoiceForm>(blankForm);

  const invoicesQuery = useQuery({
    queryKey: ["carrier-invoices", status, search],
    queryFn: () => {
      const params = new URLSearchParams();
      // "Vencidas" não é um status da API: filtra aqui com a mesma regra da lista.
      if (status !== "all" && status !== "vencidas") params.set("status", status);
      if (search) params.set("search", search);
      const qs = params.toString();
      return api
        .get<{ data: InvoiceListItem[] }>(`/carrier-invoices${qs ? `?${qs}` : ""}`)
        .then((r) => (status === "vencidas" ? r.data.filter((i) => isInvoiceOverdue(i)) : r.data));
    },
    placeholderData: keepPreviousData,
  });

  const summaryQuery = useQuery({
    queryKey: ["carrier-invoices-summary"],
    queryFn: () =>
      api.get<{ data: InvoiceSummary }>("/carrier-invoices/summary").then((r) => r.data),
  });

  const contractsQuery = useQuery({
    queryKey: ["contracts"],
    queryFn: () => api.get<{ data: ContractItem[] }>("/contracts").then((r) => r.data),
  });

  const detailQuery = useQuery({
    queryKey: ["carrier-invoice", selectedId],
    queryFn: () =>
      api.get<{ data: Invoice }>(`/carrier-invoices/${selectedId}`).then((r) => r.data),
    enabled: !!selectedId,
  });

  const contracts = useMemo(() => contractsQuery.data ?? [], [contractsQuery.data]);
  const summary = summaryQuery.data;

  const save = useMutation({
    mutationFn: (payload: unknown) =>
      editing
        ? api.put<{ data: Invoice }>(`/carrier-invoices/${editing.id}`, payload)
        : api.post<{ data: Invoice }>("/carrier-invoices", payload),
    onSuccess: (res) => {
      const wasEditing = !!editing;
      setFormOpen(false);
      setEditing(null);
      const id = res.data?.id;
      void queryClient.invalidateQueries({ queryKey: ["carrier-invoices"] });
      void queryClient.invalidateQueries({ queryKey: ["carrier-invoices-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["invoice-summary"] });
      if (id) {
        void queryClient.invalidateQueries({ queryKey: ["carrier-invoice", id] });
        setTouchedId(id);
        setSelectedId(id);
      }
      toast.success(wasEditing ? "Fatura atualizada." : "Fatura registrada.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(blankForm());
    setFormOpen(true);
  };

  const openEdit = (inv: Invoice) => {
    setEditing(inv);
    setForm(formFromInvoice(inv));
    setSelectedId(null);
    setFormOpen(true);
  };

  const submit = () =>
    save.mutate({
      carrier_id: form.carrier_id,
      invoice_number: form.invoice_number,
      series: form.series,
      issued_at: form.issued_at,
      due_date: form.due_date,
      original_due_date: form.original_due_date || form.due_date,
      payment_method: form.payment_method || null,
      notes: form.notes || null,
      items: form.items.map((item) => ({
        contract_id: item.contract_id,
        charged_value: Number(item.charged_value),
        approved_value: item.approved_value === "" ? undefined : Number(item.approved_value),
        cte_number: item.cte_number || null,
        notes: item.notes || null,
      })),
    });

  const filtered = status !== "all" || search !== "";

  return (
    <div>
      <PageHeader
        title="Faturas de frete"
        subtitle="Confira o que cada transportadora cobrou, aprove e registre o pagamento."
        actions={
          <Button onClick={openCreate}>
            <Plus /> Nova fatura
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard
          size="compact"
          label="Em aberto"
          value={summary?.open_total ?? 0}
          format={fmtCurr}
          hint={`${summary?.open_count ?? 0} fatura(s)`}
          loading={summaryQuery.isLoading}
          icon={Receipt}
        />
        <MetricCard
          size="compact"
          label="Vencidas"
          value={summary?.overdue_total ?? 0}
          format={fmtCurr}
          hint={`${summary?.overdue_count ?? 0} fatura(s)`}
          loading={summaryQuery.isLoading}
          icon={AlertTriangle}
          className={cn((summary?.overdue_count ?? 0) > 0 && "border-destructive/30")}
        />
        <MetricCard
          size="compact"
          label="Pagas no mês"
          value={summary?.paid_this_month_total ?? 0}
          format={fmtCurr}
          hint={`${summary?.paid_count ?? 0} paga(s) no total`}
          loading={summaryQuery.isLoading}
          icon={Banknote}
        />
        <MetricCard
          size="compact"
          label="Divergências"
          value={summary?.divergence_total ?? 0}
          format={fmtCurr}
          hint={`${summary?.disputed_count ?? 0} contestada(s)`}
          loading={summaryQuery.isLoading}
          icon={Scale}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          debounceMs={250}
          placeholder="Buscar fatura ou transportadora"
        />
        <FilterChips
          label="Filtrar por situação"
          options={STATUS_OPTIONS}
          value={status}
          onChange={setStatus}
        />
      </div>

      <DataTable
        data={invoicesQuery.data}
        columns={columns}
        rowKey={(i) => i.id}
        loading={invoicesQuery.isLoading}
        caption="Faturas de frete"
        initialSort={{ id: "venc", dir: "asc" }}
        highlightKey={touchedId}
        onRowClick={(i) => setSelectedId(i.id)}
        rowActionLabel={(i) => `Abrir fatura ${i.invoice_number}`}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="Nenhuma fatura com esses filtros"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setStatus("all");
                    setSearch("");
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Receipt}
              title="Nenhuma fatura registrada"
              description="Quando a transportadora cobrar, registre a fatura e confira com o que foi contratado."
              action={
                <Button size="sm" onClick={openCreate}>
                  <Plus /> Registrar fatura
                </Button>
              }
            />
          )
        }
      />

      <InvoiceFormPanel
        open={formOpen}
        onOpenChange={(o) => {
          setFormOpen(o);
          if (!o) setEditing(null);
        }}
        editing={!!editing}
        form={form}
        setForm={setForm}
        contracts={contracts}
        saving={save.isPending}
        onSubmit={submit}
      />

      <InvoiceDetailPanel
        invoiceId={selectedId}
        invoice={detailQuery.data}
        loading={detailQuery.isLoading}
        onClose={() => setSelectedId(null)}
        onEdit={openEdit}
        onChanged={setTouchedId}
      />
    </div>
  );
}
