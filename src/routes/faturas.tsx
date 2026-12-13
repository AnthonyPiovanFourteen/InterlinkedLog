import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  CheckCircle2,
  Download,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/shared/components/molecules/PageHeader";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { fmtCurr } from "@/lib/utils";
import {
  invoiceStatusLabels,
  isInvoiceOverdue,
  paymentMethodLabel,
  paymentMethodLabels,
} from "@/lib/invoices";

export const Route = createFileRoute("/faturas")({
  head: () => ({ meta: [{ title: "Faturas · InterlinkedLog" }] }),
  component: FaturasPage,
});

interface InvoiceItem {
  id: string;
  contract_id: string;
  nf_number: string;
  cte_number: string | null;
  calculated_value: number;
  charged_value: number;
  approved_value: number;
  divergence: number;
  notes: string | null;
}

interface InvoicePayment {
  id: string;
  paid_at: string;
  amount: number;
  method: string;
  reference: string | null;
  notes: string | null;
  created_at: string;
}

interface InvoiceListItem {
  id: string;
  carrier_id: string;
  carrier_name: string;
  invoice_number: string;
  series: string;
  issued_at: string;
  due_date: string;
  charged_total: number;
  approved_total: number;
  paid_total: number;
  remaining_total: number;
  divergence_total: number;
  status: string;
  payment_method: string | null;
  has_attachment: boolean;
  is_overdue: boolean;
  items_count: number;
  payments_count: number;
  created_at: string;
  updated_at: string;
}

interface Invoice extends InvoiceListItem {
  original_due_date: string;
  calculated_total: number;
  notes: string | null;
  status_reason: string | null;
  attachment_name: string | null;
  approved_at: string | null;
  approved_by: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  items: InvoiceItem[];
  payments: InvoicePayment[];
}

interface InvoiceSummary {
  open_count: number;
  open_total: number;
  overdue_count: number;
  overdue_total: number;
  due_soon_count: number;
  due_soon_total: number;
  paid_count: number;
  paid_total: number;
  paid_this_month_total: number;
  disputed_count: number;
  disputed_total: number;
  divergence_total: number;
}

interface ContractItem {
  id: string;
  nf_number: string;
  carrier_id: string;
  carrier_name: string;
  final_value: number;
  cte_number: string | null;
  status: string;
  origin_city: string;
  destination_city: string;
}

interface InvoiceFormItem {
  contract_id: string;
  charged_value: string;
  approved_value: string;
  cte_number: string;
  notes: string;
}

interface InvoiceForm {
  carrier_id: string;
  invoice_number: string;
  series: string;
  issued_at: string;
  due_date: string;
  original_due_date: string;
  payment_method: string;
  notes: string;
  items: InvoiceFormItem[];
}

function todayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function fmtDay(value: string | null | undefined): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function blankForm(): InvoiceForm {
  const today = todayISO();
  return {
    carrier_id: "",
    invoice_number: "",
    series: "",
    issued_at: today,
    due_date: today,
    original_due_date: today,
    payment_method: "BOLETO",
    notes: "",
    items: [],
  };
}

function formFromInvoice(invoice: Invoice): InvoiceForm {
  return {
    carrier_id: invoice.carrier_id,
    invoice_number: invoice.invoice_number,
    series: invoice.series,
    issued_at: invoice.issued_at,
    due_date: invoice.due_date,
    original_due_date: invoice.original_due_date,
    payment_method: invoice.payment_method ?? "",
    notes: invoice.notes ?? "",
    items: (invoice.items ?? []).map((item) => ({
      contract_id: item.contract_id,
      charged_value: String(item.charged_value),
      approved_value: String(item.approved_value),
      cte_number: item.cte_number ?? "",
      notes: item.notes ?? "",
    })),
  };
}

function FaturasPage() {
  const { isAdmin } = useAuth();

  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <PageHeader title="Faturas" subtitle="Controle de contas a pagar de frete." />
        <Card className="border-border/70 shadow-none">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Acesso restrito a administradores.
          </CardContent>
        </Card>
      </div>
    );
  }

  return <FaturasContent />;
}

function FaturasContent() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [form, setForm] = useState<InvoiceForm>(blankForm);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(todayISO);
  const [payMethod, setPayMethod] = useState("PIX");
  const [payReference, setPayReference] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [reason, setReason] = useState("");

  const invoicesQuery = useQuery({
    queryKey: ["carrier-invoices", status, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (status !== "all") params.set("status", status);
      if (search) params.set("search", search);
      const qs = params.toString();
      return api
        .get<{ data: InvoiceListItem[] }>(`/carrier-invoices${qs ? `?${qs}` : ""}`)
        .then((r) => r.data);
    },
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
    queryFn: () => {
      if (!selectedId) throw new Error("Fatura não selecionada");
      return api.get<{ data: Invoice }>(`/carrier-invoices/${selectedId}`).then((r) => r.data);
    },
    enabled: !!selectedId,
  });

  const invoice = detailQuery.data;
  const contracts = useMemo(() => contractsQuery.data ?? [], [contractsQuery.data]);
  const summary = summaryQuery.data;

  const carriers = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const contract of contracts) {
      map.set(contract.carrier_id, { id: contract.carrier_id, name: contract.carrier_name });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [contracts]);

  const carrierContracts = useMemo(
    () => contracts.filter((c) => c.carrier_id === form.carrier_id),
    [contracts, form.carrier_id],
  );

  const contractById = useMemo(() => new Map(contracts.map((c) => [c.id, c])), [contracts]);

  useEffect(() => {
    if (invoice?.status === "APROVADA") {
      setPayAmount(String(invoice.remaining_total));
    }
  }, [invoice?.id, invoice?.status, invoice?.remaining_total]);

  const refresh = (id?: string) => {
    queryClient.invalidateQueries({ queryKey: ["carrier-invoices"] });
    queryClient.invalidateQueries({ queryKey: ["carrier-invoices-summary"] });
    if (id) queryClient.invalidateQueries({ queryKey: ["carrier-invoice", id] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: unknown) =>
      editing
        ? api.put<{ data: Invoice }>(`/carrier-invoices/${editing.id}`, payload)
        : api.post<{ data: Invoice }>("/carrier-invoices", payload),
    onSuccess: (response) => {
      setFormOpen(false);
      setEditing(null);
      const id = response.data?.id;
      refresh(id);
      if (id) setSelectedId(id);
      toast.success(editing ? "Fatura atualizada." : "Fatura registrada.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => api.post(`/carrier-invoices/${id}/approve`),
    onSuccess: (_data, id) => {
      refresh(id);
      toast.success("Fatura aprovada.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const payMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: unknown }) =>
      api.post(`/carrier-invoices/${id}/pay`, payload),
    onSuccess: (_data, vars) => {
      refresh(vars.id);
      setPayReference("");
      setPayNotes("");
      toast.success("Pagamento registrado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const disputeMutation = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api.post(`/carrier-invoices/${id}/dispute`, { reason: text }),
    onSuccess: (_data, vars) => {
      refresh(vars.id);
      setReason("");
      toast.success("Fatura contestada.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const cancelMutation = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api.post(`/carrier-invoices/${id}/cancel`, { reason: text }),
    onSuccess: (_data, vars) => {
      refresh(vars.id);
      setReason("");
      toast.success("Fatura cancelada.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const uploadMutation = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const data = new FormData();
      data.append("file", file);
      return api.post(`/carrier-invoices/${id}/attachment`, data);
    },
    onSuccess: (_data, vars) => {
      refresh(vars.id);
      toast.success("Anexo enviado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(blankForm());
    setFormOpen(true);
  };

  const openEdit = (current: Invoice) => {
    setEditing(current);
    setForm(formFromInvoice(current));
    setFormOpen(true);
  };

  const toggleContract = (contract: ContractItem, checked: boolean) => {
    setForm((current) => {
      if (checked) {
        if (current.items.some((item) => item.contract_id === contract.id)) return current;
        return {
          ...current,
          items: [
            ...current.items,
            {
              contract_id: contract.id,
              charged_value: String(contract.final_value),
              approved_value: String(contract.final_value),
              cte_number: contract.cte_number ?? "",
              notes: "",
            },
          ],
        };
      }
      return {
        ...current,
        items: current.items.filter((item) => item.contract_id !== contract.id),
      };
    });
  };

  const updateItem = (contractId: string, field: keyof InvoiceFormItem, value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.contract_id === contractId ? { ...item, [field]: value } : item,
      ),
    }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.carrier_id || !form.invoice_number || form.items.length === 0) {
      toast.error("Informe a transportadora, o número da fatura e pelo menos um contrato.");
      return;
    }

    saveMutation.mutate({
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
  };

  const submitPayment = (event: FormEvent) => {
    event.preventDefault();
    if (!invoice) return;
    payMutation.mutate({
      id: invoice.id,
      payload: {
        amount: Number(payAmount),
        paid_at: payDate,
        method: payMethod,
        reference: payReference || null,
        notes: payNotes || null,
      },
    });
  };

  const downloadAttachment = async (current: Invoice) => {
    const token = localStorage.getItem("token");
    const res = await fetch(`/api/v1/carrier-invoices/${current.id}/attachment`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      toast.error("Erro ao baixar o anexo.");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = current.attachment_name ?? "fatura";
    a.click();
    URL.revokeObjectURL(url);
  };

  const list = invoicesQuery.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Faturas de Frete"
        subtitle="Contas a pagar das transportadoras, vinculadas às contratações."
        actions={
          <Button onClick={openCreate}>
            <Plus className="mr-1 h-4 w-4" /> Nova fatura
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon={<Receipt className="h-4 w-4" />}
          title="Em aberto"
          value={fmtCurr(summary?.open_total ?? 0)}
          hint={`${summary?.open_count ?? 0} fatura(s)`}
        />
        <SummaryCard
          icon={<AlertTriangle className="h-4 w-4" />}
          title="Vencidas"
          value={fmtCurr(summary?.overdue_total ?? 0)}
          hint={`${summary?.overdue_count ?? 0} fatura(s)`}
          tone="destructive"
        />
        <SummaryCard
          icon={<Banknote className="h-4 w-4" />}
          title="Pagas no mês"
          value={fmtCurr(summary?.paid_this_month_total ?? 0)}
          hint={`${summary?.paid_count ?? 0} paga(s) no total`}
          tone="success"
        />
        <SummaryCard
          icon={<FileText className="h-4 w-4" />}
          title="Divergências"
          value={fmtCurr(summary?.divergence_total ?? 0)}
          hint={`${summary?.disputed_count ?? 0} contestada(s)`}
          tone="warning"
        />
      </div>

      <Card className="border-border/70 shadow-none">
        <CardContent className="flex flex-wrap items-center gap-2 p-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por fatura ou transportadora"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-9 w-80 pl-8"
            />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9 w-48">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos status</SelectItem>
              {Object.entries(invoiceStatusLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Fatura</TableHead>
                <TableHead>Transportadora</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead className="text-right">Cobrado</TableHead>
                <TableHead className="text-right">Aprovado</TableHead>
                <TableHead className="text-right">Pago</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoicesQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    Carregando...
                  </TableCell>
                </TableRow>
              ) : list.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    Nenhuma fatura encontrada.
                  </TableCell>
                </TableRow>
              ) : (
                list.map((item) => {
                  const overdue = isInvoiceOverdue(item);
                  return (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer"
                      onClick={() => setSelectedId(item.id)}
                    >
                      <TableCell>
                        <div className="flex items-center gap-2 font-medium">
                          {item.invoice_number}
                          {item.series ? (
                            <span className="text-xs text-muted-foreground">/ {item.series}</span>
                          ) : null}
                          {item.has_attachment ? (
                            <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>{item.carrier_name}</TableCell>
                      <TableCell className={overdue ? "font-medium text-destructive" : ""}>
                        <span className="inline-flex items-center gap-1.5">
                          <CalendarDays className="h-3.5 w-3.5" />
                          {fmtDay(item.due_date)}
                          {overdue ? (
                            <Badge variant="outline" className="text-[10px]">
                              vencida
                            </Badge>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmtCurr(item.charged_total)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmtCurr(item.approved_total)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmtCurr(item.paid_total)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.status} />
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Sheet open={formOpen} onOpenChange={setFormOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
          <SheetHeader>
            <SheetTitle>{editing ? "Editar fatura" : "Nova fatura"}</SheetTitle>
            <SheetDescription>
              Registre a fatura da transportadora e vincule os contratos que ela cobre.
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={submit} className="space-y-5 px-4 pb-8">
            <section className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Transportadora</Label>
                <Select
                  value={form.carrier_id}
                  onValueChange={(value) =>
                    setForm((current) => ({ ...current, carrier_id: value, items: [] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a transportadora" />
                  </SelectTrigger>
                  <SelectContent>
                    {carriers.map((carrier) => (
                      <SelectItem key={carrier.id} value={carrier.id}>
                        {carrier.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {carriers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhum contrato disponível para faturar.
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label>Número da fatura</Label>
                <Input
                  value={form.invoice_number}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, invoice_number: event.target.value }))
                  }
                  placeholder="Ex.: 12345"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Série</Label>
                <Input
                  value={form.series}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, series: event.target.value }))
                  }
                  placeholder="Opcional"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Emissão</Label>
                <Input
                  type="date"
                  value={form.issued_at}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, issued_at: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Vencimento</Label>
                <Input
                  type="date"
                  value={form.due_date}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, due_date: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Vencimento original</Label>
                <Input
                  type="date"
                  value={form.original_due_date}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, original_due_date: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Forma de pagamento prevista</Label>
                <Select
                  value={form.payment_method}
                  onValueChange={(value) =>
                    setForm((current) => ({ ...current, payment_method: value }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Opcional" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(paymentMethodLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Observações</Label>
                <textarea
                  value={form.notes}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  rows={2}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  placeholder="Opcional"
                />
              </div>
            </section>

            <Separator />

            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">Contratos da fatura</h3>
                <p className="text-xs text-muted-foreground">
                  Selecione os contratos cobertos por esta fatura e confira os valores.
                </p>
              </div>

              {!form.carrier_id ? (
                <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                  Selecione a transportadora para listar os contratos.
                </p>
              ) : carrierContracts.length === 0 ? (
                <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                  Nenhum contrato encontrado para esta transportadora.
                </p>
              ) : (
                <div className="space-y-2">
                  {carrierContracts.map((contract) => {
                    const selected = form.items.some((item) => item.contract_id === contract.id);
                    return (
                      <label
                        key={contract.id}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm"
                      >
                        <span className="flex items-center gap-3">
                          <Checkbox
                            checked={selected}
                            onCheckedChange={(checked) =>
                              toggleContract(contract, checked === true)
                            }
                          />
                          <span>
                            <span className="font-medium">NF {contract.nf_number}</span>
                            <span className="ml-2 text-xs text-muted-foreground">
                              {contract.origin_city} → {contract.destination_city}
                            </span>
                          </span>
                        </span>
                        <span className="font-medium tabular-nums">
                          {fmtCurr(contract.final_value)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              {form.items.length > 0 ? (
                <div className="space-y-3">
                  {form.items.map((item) => {
                    const contract = contractById.get(item.contract_id);
                    if (!contract) return null;
                    return (
                      <div key={item.contract_id} className="rounded-md border border-border p-3">
                        <div className="mb-2 flex items-center justify-between text-sm">
                          <span className="font-medium">NF {contract.nf_number}</span>
                          <span className="text-xs text-muted-foreground">
                            Contratado: {fmtCurr(contract.final_value)}
                          </span>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div className="space-y-1">
                            <Label className="text-xs">Valor cobrado</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.charged_value}
                              onChange={(event) =>
                                updateItem(item.contract_id, "charged_value", event.target.value)
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Valor aprovado</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.approved_value}
                              onChange={(event) =>
                                updateItem(item.contract_id, "approved_value", event.target.value)
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">CT-e</Label>
                            <Input
                              value={item.cte_number}
                              onChange={(event) =>
                                updateItem(item.contract_id, "cte_number", event.target.value)
                              }
                              placeholder="Opcional"
                            />
                          </div>
                        </div>
                        <div className="mt-2 space-y-1">
                          <Label className="text-xs">Observação do item</Label>
                          <Input
                            value={item.notes}
                            onChange={(event) =>
                              updateItem(item.contract_id, "notes", event.target.value)
                            }
                            placeholder="Opcional"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>

            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending
                  ? "Salvando..."
                  : editing
                    ? "Salvar alterações"
                    : "Registrar fatura"}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      <Sheet open={!!selectedId} onOpenChange={(open) => !open && setSelectedId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
          {detailQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">Carregando...</div>
          ) : !invoice ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Fatura não encontrada.
            </div>
          ) : (
            <>
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2">
                  Fatura {invoice.invoice_number}
                  {invoice.series ? (
                    <span className="text-sm text-muted-foreground">/ {invoice.series}</span>
                  ) : null}
                  <StatusBadge status={invoice.status} />
                </SheetTitle>
                <SheetDescription>
                  {invoice.carrier_name} · emitida em {fmtDay(invoice.issued_at)} · vence em{" "}
                  {fmtDay(invoice.due_date)}
                </SheetDescription>
              </SheetHeader>

              <div className="space-y-5 px-4 pb-8">
                <div className="grid grid-cols-2 gap-3 rounded-md border border-border p-3 text-sm sm:grid-cols-4">
                  <Money label="Cobrado" value={invoice.charged_total} />
                  <Money label="Calculado" value={invoice.calculated_total} />
                  <Money label="Aprovado" value={invoice.approved_total} />
                  <Money label="Pago" value={invoice.paid_total} />
                  <Money label="Saldo" value={invoice.remaining_total} />
                  <Money
                    label="Divergência"
                    value={invoice.divergence_total}
                    tone={invoice.divergence_total > 0 ? "warning" : undefined}
                  />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Forma prevista
                    </div>
                    <div className="font-medium">{paymentMethodLabel(invoice.payment_method)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Anexo
                    </div>
                    <div className="font-medium">
                      {invoice.has_attachment ? invoice.attachment_name : "Sem anexo"}
                    </div>
                  </div>
                </div>

                {invoice.notes ? (
                  <p className="rounded-md bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                    {invoice.notes}
                  </p>
                ) : null}
                {invoice.status_reason ? (
                  <p className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                    {invoice.status_reason}
                  </p>
                ) : null}

                <section>
                  <h3 className="mb-2 text-sm font-semibold">Contratos cobertos</h3>
                  <div className="overflow-hidden rounded-md border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>NF</TableHead>
                          <TableHead>CT-e</TableHead>
                          <TableHead className="text-right">Contratado</TableHead>
                          <TableHead className="text-right">Cobrado</TableHead>
                          <TableHead className="text-right">Aprovado</TableHead>
                          <TableHead className="text-right">Divergência</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(invoice.items ?? []).map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="font-medium">{item.nf_number}</TableCell>
                            <TableCell>{item.cte_number ?? "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {fmtCurr(item.calculated_value)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {fmtCurr(item.charged_value)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {fmtCurr(item.approved_value)}
                            </TableCell>
                            <TableCell
                              className={`text-right tabular-nums ${item.divergence > 0 ? "text-destructive" : ""}`}
                            >
                              {fmtCurr(item.divergence)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </section>

                <section>
                  <h3 className="mb-2 text-sm font-semibold">Pagamentos</h3>
                  {(invoice.payments ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhum pagamento registrado.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {(invoice.payments ?? []).map((payment) => (
                        <div
                          key={payment.id}
                          className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm"
                        >
                          <span>
                            {fmtDay(payment.paid_at)} · {paymentMethodLabel(payment.method)}
                            {payment.reference ? ` · ${payment.reference}` : ""}
                          </span>
                          <span className="font-medium tabular-nums">
                            {fmtCurr(payment.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <Separator />

                <section className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {["RECEBIDA", "EM_CONFERENCIA", "CONTESTADA"].includes(invoice.status) ? (
                      <Button
                        onClick={() => approveMutation.mutate(invoice.id)}
                        disabled={approveMutation.isPending}
                      >
                        <CheckCircle2 className="mr-1 h-4 w-4" /> Aprovar
                      </Button>
                    ) : null}
                    {["RECEBIDA", "EM_CONFERENCIA"].includes(invoice.status) ? (
                      <Button variant="outline" onClick={() => openEdit(invoice)}>
                        <Pencil className="mr-1 h-4 w-4" /> Editar
                      </Button>
                    ) : null}
                    {invoice.has_attachment ? (
                      <Button variant="outline" onClick={() => downloadAttachment(invoice)}>
                        <Download className="mr-1 h-4 w-4" /> Baixar anexo
                      </Button>
                    ) : null}
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent">
                      <Paperclip className="h-4 w-4" />
                      {uploadMutation.isPending ? "Enviando..." : "Anexar"}
                      <input
                        type="file"
                        className="hidden"
                        accept=".pdf,.xml,.jpg,.jpeg,.png"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) uploadMutation.mutate({ id: invoice.id, file });
                          event.target.value = "";
                        }}
                      />
                    </label>
                  </div>

                  {invoice.status === "APROVADA" ? (
                    <form
                      onSubmit={submitPayment}
                      className="space-y-3 rounded-md border border-border p-3"
                    >
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <Banknote className="h-4 w-4" /> Registrar pagamento
                      </h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs">Valor</Label>
                          <Input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={payAmount}
                            onChange={(event) => setPayAmount(event.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Data</Label>
                          <Input
                            type="date"
                            value={payDate}
                            onChange={(event) => setPayDate(event.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Forma</Label>
                          <Select value={payMethod} onValueChange={setPayMethod}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {Object.entries(paymentMethodLabels).map(([value, label]) => (
                                <SelectItem key={value} value={value}>
                                  {label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Referência</Label>
                          <Input
                            value={payReference}
                            onChange={(event) => setPayReference(event.target.value)}
                            placeholder="Opcional"
                          />
                        </div>
                      </div>
                      <Button type="submit" disabled={payMutation.isPending}>
                        {payMutation.isPending ? "Registrando..." : "Registrar pagamento"}
                      </Button>
                    </form>
                  ) : null}

                  {!["PAGA", "CANCELADA"].includes(invoice.status) ? (
                    <div className="space-y-2 rounded-md border border-border p-3">
                      <h3 className="text-sm font-semibold">Contestar ou cancelar</h3>
                      <textarea
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        rows={2}
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        placeholder="Motivo (obrigatório)"
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          disabled={disputeMutation.isPending || reason.trim().length < 3}
                          onClick={() => disputeMutation.mutate({ id: invoice.id, text: reason })}
                        >
                          <AlertTriangle className="mr-1 h-4 w-4" /> Contestar
                        </Button>
                        <Button
                          variant="destructive"
                          disabled={cancelMutation.isPending || reason.trim().length < 3}
                          onClick={() => cancelMutation.mutate({ id: invoice.id, text: reason })}
                        >
                          <XCircle className="mr-1 h-4 w-4" /> Cancelar
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </section>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function SummaryCard({
  icon,
  title,
  value,
  hint,
  tone,
}: {
  icon: ReactNode;
  title: string;
  value: string;
  hint: string;
  tone?: "destructive" | "success" | "warning";
}) {
  return (
    <Card className="border-border/70 shadow-none">
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {title}
          </span>
          <span className={tone === "destructive" ? "text-destructive" : "text-muted-foreground"}>
            {icon}
          </span>
        </div>
        <div
          className={`mt-2 text-xl font-semibold tabular-nums ${tone === "destructive" ? "text-destructive" : tone === "success" ? "text-success" : ""}`}
        >
          {value}
        </div>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </CardContent>
    </Card>
  );
}

function Money({ label, value, tone }: { label: string; value: number; tone?: "warning" }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div
        className={`font-semibold tabular-nums ${tone === "warning" ? "text-warning-foreground" : ""}`}
      >
        {fmtCurr(value)}
      </div>
    </div>
  );
}
