import { useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, fmtCurr } from "@/lib/utils";
import { paymentMethodLabels } from "@/lib/invoices";
import { Field } from "@/shared/components/molecules/Field";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { DetailPanel } from "@/shared/components/organisms/DetailPanel";
import { duration, ease } from "@/shared/motion";
import type { ContractItem, InvoiceForm, InvoiceFormItem } from "./types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: boolean;
  form: InvoiceForm;
  setForm: (updater: (f: InvoiceForm) => InvoiceForm) => void;
  contracts: ContractItem[];
  saving: boolean;
  onSubmit: () => void;
}

/** Erros do formulário, mostrados ao lado de cada campo depois da 1ª tentativa. */
function validate(f: InvoiceForm) {
  const e: Record<string, string> = {};
  if (!f.carrier_id) e.carrier_id = "Escolha a transportadora.";
  if (!f.invoice_number.trim()) e.invoice_number = "Informe o número da fatura.";
  if (!f.due_date) e.due_date = "Informe o vencimento.";
  if (f.items.length === 0) e.items = "Marque pelo menos um contrato coberto pela fatura.";
  f.items.forEach((it) => {
    if (it.charged_value === "" || Number(it.charged_value) < 0)
      e[`item.${it.contract_id}`] = "Informe o valor cobrado.";
  });
  return e;
}

export function InvoiceFormPanel({
  open,
  onOpenChange,
  editing,
  form,
  setForm,
  contracts,
  saving,
  onSubmit,
}: Props) {
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? validate(form) : {};

  const carriers = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of contracts) map.set(c.carrier_id, c.carrier_name);
    return [...map]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [contracts]);

  const carrierContracts = contracts.filter((c) => c.carrier_id === form.carrier_id);
  const contractById = new Map(contracts.map((c) => [c.id, c]));

  const set = <K extends keyof InvoiceForm>(key: K, value: InvoiceForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const toggle = (c: ContractItem, checked: boolean) =>
    setForm((f) => {
      if (!checked) return { ...f, items: f.items.filter((i) => i.contract_id !== c.id) };
      if (f.items.some((i) => i.contract_id === c.id)) return f;
      return {
        ...f,
        items: [
          ...f.items,
          {
            contract_id: c.id,
            charged_value: String(c.final_value),
            approved_value: String(c.final_value),
            cte_number: c.cte_number ?? "",
            notes: "",
          },
        ],
      };
    });

  const updateItem = (id: string, field: keyof InvoiceFormItem, value: string) =>
    setForm((f) => ({
      ...f,
      items: f.items.map((i) => (i.contract_id === id ? { ...i, [field]: value } : i)),
    }));

  const charged = form.items.reduce((s, i) => s + (Number(i.charged_value) || 0), 0);
  const contracted = form.items.reduce(
    (s, i) => s + (contractById.get(i.contract_id)?.final_value ?? 0),
    0,
  );
  const diff = charged - contracted;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (Object.keys(validate(form)).length > 0) {
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("[role=dialog] [aria-invalid=true]")?.focus(),
      );
      return;
    }
    onSubmit();
  };

  return (
    <DetailPanel
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setAttempted(false);
      }}
      size="xl"
      title={editing ? "Editar fatura" : "Nova fatura"}
      description="Registre a cobrança da transportadora e marque os fretes que ela cobre."
      footer={
        <>
          {form.items.length > 0 && (
            <p className="mr-auto text-xs text-muted-foreground">
              <span className="num font-medium text-foreground">{fmtCurr(charged)}</span> cobrado
              {Math.abs(diff) > 0.005 && (
                <span className={cn("num ml-1", diff > 0 ? "text-destructive" : "text-success")}>
                  ({diff > 0 ? "+" : ""}
                  {fmtCurr(diff)} vs contratado)
                </span>
              )}
            </p>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="invoice-form" disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            {editing ? "Salvar alterações" : "Registrar fatura"}
          </Button>
        </>
      }
    >
      <form id="invoice-form" onSubmit={submit} noValidate className="space-y-7">
        <section className="grid gap-4 sm:grid-cols-6">
          <Field
            label="Transportadora"
            required
            error={errors.carrier_id}
            controlId="inv-carrier"
            hint={carriers.length === 0 ? "Nenhum frete contratado para faturar." : undefined}
            className="sm:col-span-6"
          >
            <Select
              value={form.carrier_id}
              onValueChange={(v) => setForm((f) => ({ ...f, carrier_id: v, items: [] }))}
            >
              <SelectTrigger id="inv-carrier" aria-invalid={!!errors.carrier_id || undefined}>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {carriers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            label="Número da fatura"
            required
            error={errors.invoice_number}
            className="sm:col-span-4"
          >
            <Input
              value={form.invoice_number}
              onChange={(e) => set("invoice_number", e.target.value)}
              placeholder="Ex.: 12345"
              autoComplete="off"
            />
          </Field>
          <Field label="Série" hint="Opcional" className="sm:col-span-2">
            <Input value={form.series} onChange={(e) => set("series", e.target.value)} />
          </Field>
          <Field label="Emissão" className="sm:col-span-2">
            <Input
              type="date"
              value={form.issued_at}
              onChange={(e) => set("issued_at", e.target.value)}
            />
          </Field>
          <Field label="Vencimento" required error={errors.due_date} className="sm:col-span-2">
            <Input
              type="date"
              value={form.due_date}
              onChange={(e) => set("due_date", e.target.value)}
            />
          </Field>
          <Field label="Vencimento original" hint="Se foi prorrogada" className="sm:col-span-2">
            <Input
              type="date"
              value={form.original_due_date}
              onChange={(e) => set("original_due_date", e.target.value)}
            />
          </Field>
          <Field label="Forma de pagamento" controlId="inv-method" className="sm:col-span-2">
            <Select value={form.payment_method} onValueChange={(v) => set("payment_method", v)}>
              <SelectTrigger id="inv-method">
                <SelectValue placeholder="Opcional" />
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
          <Field label="Observações" className="sm:col-span-4">
            <Textarea
              rows={1}
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder="Opcional"
            />
          </Field>
        </section>

        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold">Fretes cobrados</h3>
            <p className="text-xs text-muted-foreground">
              Marque os fretes que a fatura cobre. Ajuste o valor se a transportadora cobrou
              diferente do contratado.
            </p>
          </div>

          {!form.carrier_id ? (
            <div className="rounded-lg border border-dashed">
              <EmptyState
                size="compact"
                icon={Receipt}
                title="Escolha a transportadora"
                description="Os fretes contratados com ela aparecem aqui."
              />
            </div>
          ) : carrierContracts.length === 0 ? (
            <div className="rounded-lg border border-dashed">
              <EmptyState
                size="compact"
                icon={Receipt}
                title="Nenhum frete com esta transportadora"
              />
            </div>
          ) : (
            <ul className="divide-y rounded-lg border">
              {carrierContracts.map((c) => {
                const item = form.items.find((i) => i.contract_id === c.id);
                const itemError = errors[`item.${c.id}`];
                const itemDiff = item ? (Number(item.charged_value) || 0) - c.final_value : 0;
                return (
                  <li key={c.id} className={cn(item && "bg-primary-subtle/50")}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm">
                      <Checkbox checked={!!item} onCheckedChange={(v) => toggle(c, v === true)} />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">NF {c.nf_number}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {c.origin_city} → {c.destination_city}
                        </span>
                      </span>
                      <span className="num text-xs text-muted-foreground">contratado</span>
                      <span className="num w-24 text-right font-medium">
                        {fmtCurr(c.final_value)}
                      </span>
                    </label>
                    <AnimatePresence initial={false}>
                      {item && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: duration.base, ease: ease.out }}
                          className="overflow-hidden"
                        >
                          <div className="grid gap-3 px-3 pb-3 pl-10 sm:grid-cols-4">
                            <Field label="Cobrado (R$)" required error={itemError}>
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={item.charged_value}
                                onChange={(e) => updateItem(c.id, "charged_value", e.target.value)}
                                className={cn(
                                  Math.abs(itemDiff) > 0.005 && !itemError && "border-warning/60",
                                )}
                              />
                            </Field>
                            <Field label="Aprovado (R$)">
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={item.approved_value}
                                onChange={(e) => updateItem(c.id, "approved_value", e.target.value)}
                              />
                            </Field>
                            <Field label="CT-e">
                              <Input
                                value={item.cte_number}
                                onChange={(e) => updateItem(c.id, "cte_number", e.target.value)}
                              />
                            </Field>
                            <Field label="Observação">
                              <Input
                                value={item.notes}
                                onChange={(e) => updateItem(c.id, "notes", e.target.value)}
                              />
                            </Field>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </li>
                );
              })}
            </ul>
          )}
          {errors.items && (
            <p role="alert" className="text-xs text-destructive">
              {errors.items}
            </p>
          )}
        </section>
      </form>
    </DetailPanel>
  );
}
