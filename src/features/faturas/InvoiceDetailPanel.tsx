import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Download,
  Loader2,
  Paperclip,
  Pencil,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { cn, fmtCurr } from "@/lib/utils";
import { downloadFromApi } from "@/lib/download";
import { isInvoiceOverdue, paymentMethodLabel, paymentMethodLabels } from "@/lib/invoices";
import { StatusBadge } from "@/shared/components/atoms/StatusBadge";
import { Field } from "@/shared/components/molecules/Field";
import { FlowStepper } from "@/shared/components/molecules/FlowStepper";
import { DetailPanel, DetailRow } from "@/shared/components/organisms/DetailPanel";
import { fmtDay, todayISO } from "./form";
import type { Invoice } from "./types";

const STEPS = [
  { id: "recebida", label: "Recebida" },
  { id: "conferencia", label: "Conferência" },
  { id: "aprovada", label: "Aprovada" },
  { id: "paga", label: "Paga" },
];

/** Etapa do fluxo de contas a pagar; null quando a fatura saiu do fluxo. */
function stageOf(status: string): number | null {
  return (
    (
      { RECEBIDA: 1, EM_CONFERENCIA: 1, CONTESTADA: 1, APROVADA: 3, PAGA: 4 } as Record<
        string,
        number
      >
    )[status] ?? null
  );
}

type ReasonAction = "dispute" | "cancel";

interface Props {
  invoiceId: string | null;
  invoice: Invoice | undefined;
  loading: boolean;
  onClose: () => void;
  onEdit: (invoice: Invoice) => void;
  onChanged: (id: string) => void;
}

export function InvoiceDetailPanel({
  invoiceId,
  invoice,
  loading,
  onClose,
  onEdit,
  onChanged,
}: Props) {
  const queryClient = useQueryClient();
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(todayISO);
  const [payMethod, setPayMethod] = useState("PIX");
  const [payReference, setPayReference] = useState("");
  const [reasonAction, setReasonAction] = useState<ReasonAction | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (invoice?.status === "APROVADA") setPayAmount(String(invoice.remaining_total));
  }, [invoice?.id, invoice?.status, invoice?.remaining_total]);

  const refresh = (id: string) => {
    void queryClient.invalidateQueries({ queryKey: ["carrier-invoices"] });
    void queryClient.invalidateQueries({ queryKey: ["carrier-invoices-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["carrier-invoice", id] });
    void queryClient.invalidateQueries({ queryKey: ["invoice-summary"] });
    onChanged(id);
  };

  const approve = useMutation({
    mutationFn: (id: string) => api.post(`/carrier-invoices/${id}/approve`),
    onSuccess: (_d, id) => {
      refresh(id);
      toast.success("Fatura aprovada. Já pode registrar o pagamento.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const pay = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: unknown }) =>
      api.post(`/carrier-invoices/${id}/pay`, payload),
    onSuccess: (_d, v) => {
      refresh(v.id);
      setPayReference("");
      toast.success("Pagamento registrado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const withReason = useMutation({
    mutationFn: ({ id, action, text }: { id: string; action: ReasonAction; text: string }) =>
      api.post(`/carrier-invoices/${id}/${action}`, { reason: text }),
    onSuccess: (_d, v) => {
      refresh(v.id);
      setReason("");
      setReasonAction(null);
      toast.success(v.action === "dispute" ? "Fatura contestada." : "Fatura cancelada.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const upload = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const fd = new FormData();
      fd.append("file", file);
      return api.post(`/carrier-invoices/${id}/attachment`, fd);
    },
    onSuccess: (_d, v) => {
      refresh(v.id);
      toast.success("Anexo enviado.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const submitPayment = (e: FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    pay.mutate({
      id: invoice.id,
      payload: {
        amount: Number(payAmount),
        paid_at: payDate,
        method: payMethod,
        reference: payReference || null,
        notes: null,
      },
    });
  };

  const stage = invoice ? stageOf(invoice.status) : null;
  const overdue = invoice ? isInvoiceOverdue(invoice) : false;
  const canApprove =
    invoice && ["RECEBIDA", "EM_CONFERENCIA", "CONTESTADA"].includes(invoice.status);
  const canEdit = invoice && ["RECEBIDA", "EM_CONFERENCIA"].includes(invoice.status);
  const canDispute = invoice && !["PAGA", "CANCELADA"].includes(invoice.status);
  const paidPct =
    invoice && invoice.approved_total > 0
      ? Math.min(100, (invoice.paid_total / invoice.approved_total) * 100)
      : 0;

  return (
    <>
      <DetailPanel
        open={!!invoiceId}
        onOpenChange={(o) => !o && onClose()}
        size="xl"
        title={
          invoice
            ? `Fatura ${invoice.invoice_number}${invoice.series ? ` / ${invoice.series}` : ""}`
            : "Fatura"
        }
        badge={invoice && <StatusBadge status={invoice.status} />}
        description={
          invoice && (
            <>
              {invoice.carrier_name} · emitida em {fmtDay(invoice.issued_at)} ·{" "}
              <span className={cn(overdue && "font-medium text-destructive")}>
                {overdue ? "venceu" : "vence"} em {fmtDay(invoice.due_date)}
              </span>
            </>
          )
        }
        footer={
          invoice &&
          (canDispute || canEdit || canApprove) && (
            <>
              {canDispute && (
                <div className="mr-auto flex gap-1">
                  <Button variant="ghost" onClick={() => setReasonAction("dispute")}>
                    <AlertTriangle /> Contestar
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setReasonAction("cancel")}
                  >
                    <XCircle /> Cancelar
                  </Button>
                </div>
              )}
              {canEdit && (
                <Button variant="outline" onClick={() => onEdit(invoice)}>
                  <Pencil /> Editar
                </Button>
              )}
              {canApprove && (
                <Button onClick={() => approve.mutate(invoice.id)} disabled={approve.isPending}>
                  {approve.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
                  Aprovar
                </Button>
              )}
            </>
          )
        }
      >
        {loading || !invoice ? (
          <div className="space-y-4">
            <Skeleton className="h-12" />
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <div className="space-y-6">
            {stage !== null && <FlowStepper steps={STEPS} current={stage} />}

            {invoice.status_reason && (
              <p className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {invoice.status_reason}
              </p>
            )}

            {/* Valores: o saldo é a leitura principal; o resto explica de onde ele vem. */}
            <section className="rounded-lg border p-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                    Saldo a pagar
                  </p>
                  <p className="num text-2xl font-semibold tracking-tight">
                    {fmtCurr(invoice.remaining_total)}
                  </p>
                </div>
                <p className="num text-xs text-muted-foreground">
                  {fmtCurr(invoice.paid_total)} pagos de {fmtCurr(invoice.approved_total)} aprovados
                </p>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-success transition-[width] duration-700 ease-(--ease-out)"
                  style={{ width: `${paidPct}%` }}
                />
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <DetailRow label="Cobrado">
                  <span className="num">{fmtCurr(invoice.charged_total)}</span>
                </DetailRow>
                <DetailRow label="Contratado">
                  <span className="num">{fmtCurr(invoice.calculated_total)}</span>
                </DetailRow>
                <DetailRow label="Divergência">
                  <span
                    className={cn(
                      "num",
                      invoice.divergence_total > 0 && "font-medium text-destructive",
                    )}
                  >
                    {fmtCurr(invoice.divergence_total)}
                  </span>
                </DetailRow>
                <DetailRow label="Forma prevista">
                  {paymentMethodLabel(invoice.payment_method)}
                </DetailRow>
              </dl>
            </section>

            {invoice.notes && (
              <p className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted-foreground">
                {invoice.notes}
              </p>
            )}

            {invoice.status === "APROVADA" && (
              <form
                onSubmit={submitPayment}
                className="space-y-3 rounded-lg border border-primary/25 bg-primary-subtle/60 p-4"
              >
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Banknote className="h-4 w-4 text-primary" /> Registrar pagamento
                </h3>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Valor (R$)" required>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                    />
                  </Field>
                  <Field label="Data">
                    <Input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                    />
                  </Field>
                  <Field label="Forma" controlId="pay-method">
                    <Select value={payMethod} onValueChange={setPayMethod}>
                      <SelectTrigger id="pay-method">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(paymentMethodLabels).map(([v, l]) => (
                          <SelectItem key={v} value={v}>
                            {l}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Referência">
                    <Input
                      value={payReference}
                      onChange={(e) => setPayReference(e.target.value)}
                      placeholder="Opcional"
                    />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" disabled={pay.isPending || !(Number(payAmount) > 0)}>
                    {pay.isPending && <Loader2 className="animate-spin" />}
                    Registrar pagamento
                  </Button>
                </div>
              </form>
            )}

            <section className="space-y-2">
              <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Fretes cobrados
              </h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="border-b bg-surface-sunken/60 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">NF</th>
                      <th className="px-3 py-2 text-left font-medium">CT-e</th>
                      <th className="px-3 py-2 text-right font-medium">Contratado</th>
                      <th className="px-3 py-2 text-right font-medium">Cobrado</th>
                      <th className="px-3 py-2 text-right font-medium">Aprovado</th>
                      <th className="px-3 py-2 text-right font-medium">Diferença</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(invoice.items ?? []).map((it) => (
                      <tr key={it.id}>
                        <td className="px-3 py-2 font-medium">{it.nf_number}</td>
                        <td className="num px-3 py-2 text-muted-foreground">
                          {it.cte_number ?? "—"}
                        </td>
                        <td className="num px-3 py-2 text-right">{fmtCurr(it.calculated_value)}</td>
                        <td className="num px-3 py-2 text-right">{fmtCurr(it.charged_value)}</td>
                        <td className="num px-3 py-2 text-right">{fmtCurr(it.approved_value)}</td>
                        <td
                          className={cn(
                            "num px-3 py-2 text-right",
                            it.divergence > 0
                              ? "font-medium text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {it.divergence > 0
                            ? `+${fmtCurr(it.divergence)}`
                            : fmtCurr(it.divergence)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Pagamentos
              </h3>
              {(invoice.payments ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum pagamento registrado.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {invoice.payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span>
                        <span className="num">{fmtDay(p.paid_at)}</span> ·{" "}
                        {paymentMethodLabel(p.method)}
                        {p.reference && (
                          <span className="text-muted-foreground"> · {p.reference}</span>
                        )}
                      </span>
                      <span className="num font-medium">{fmtCurr(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  {invoice.has_attachment ? invoice.attachment_name : "Sem documento anexado"}
                </span>
              </span>
              <div className="flex gap-2">
                {invoice.has_attachment && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadFromApi(
                        `/carrier-invoices/${invoice.id}/attachment`,
                        invoice.attachment_name ?? "fatura",
                      ).catch(() => toast.error("Erro ao baixar o anexo."))
                    }
                  >
                    <Download /> Baixar
                  </Button>
                )}
                <Button asChild size="sm" variant="outline">
                  <label className="cursor-pointer">
                    {upload.isPending ? <Loader2 className="animate-spin" /> : <Paperclip />}
                    {invoice.has_attachment ? "Substituir" : "Anexar"}
                    <input
                      type="file"
                      className="hidden"
                      accept=".pdf,.xml,.jpg,.jpeg,.png"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) upload.mutate({ id: invoice.id, file });
                        e.target.value = "";
                      }}
                    />
                  </label>
                </Button>
              </div>
            </section>
          </div>
        )}
      </DetailPanel>

      <AlertDialog open={!!reasonAction} onOpenChange={(o) => !o && setReasonAction(null)}>
        <AlertDialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (invoice && reasonAction && reason.trim().length >= 3)
                withReason.mutate({ id: invoice.id, action: reasonAction, text: reason.trim() });
            }}
            className="space-y-4"
          >
            <AlertDialogHeader>
              <AlertDialogTitle>
                {reasonAction === "dispute"
                  ? `Contestar a fatura ${invoice?.invoice_number}?`
                  : `Cancelar a fatura ${invoice?.invoice_number}?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {reasonAction === "dispute"
                  ? "Ela volta para conferência até a transportadora corrigir. Dá para aprovar depois."
                  : "A fatura sai das contas a pagar. Não dá para desfazer."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Field
              label="Motivo"
              required
              hint="Mínimo de 3 caracteres. Fica registrado na fatura."
            >
              <Textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                autoFocus
              />
            </Field>
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Voltar</AlertDialogCancel>
              <Button
                type="submit"
                variant={reasonAction === "cancel" ? "destructive" : "default"}
                disabled={reason.trim().length < 3 || withReason.isPending}
              >
                {withReason.isPending && <Loader2 className="animate-spin" />}
                {reasonAction === "dispute" ? "Contestar fatura" : "Cancelar fatura"}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
