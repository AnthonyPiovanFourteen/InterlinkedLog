import { useState, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { ArrowRight, ChevronDown, Package, Pencil, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, fmtCurr } from "@/lib/utils";
import { Field } from "@/shared/components/molecules/Field";
import { duration, ease, spring } from "@/shared/motion";
import {
  CONDITION_LABELS,
  CUBAGE_FACTOR,
  MODAL_LABELS,
  OPERATION_LABELS,
  maskCep,
  type CargoMode,
  type FormState,
  type ItemForm,
  type StepErrors,
} from "./form";
import type { QuotationTotals } from "@/lib/quotation";

const kg = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} kg`;
const m3 = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} m³`;

/* ------------------------------------------------------------- utilidades */

function Group({
  title,
  hint,
  children,
  className,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-4", className)}>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function OptionalSelect({
  id,
  value,
  onChange,
  options,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  options: Record<string, string>;
}) {
  return (
    <Select value={value || "__any"} onValueChange={(v) => onChange(v === "__any" ? "" : v)}>
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__any">Qualquer</SelectItem>
        {Object.entries(options).map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface StepProps {
  form: FormState;
  setField: (field: keyof FormState, value: string) => void;
  errors: StepErrors;
}

/* ------------------------------------------------------ etapa 1: nota/rota */

export function StepNota({ form, setField, errors, xml }: StepProps & { xml: ReactNode }) {
  const hasAddress = [
    form.origin_street,
    form.origin_number,
    form.origin_district,
    form.destination_street,
    form.destination_number,
    form.destination_district,
  ].some(Boolean);
  // Abre sozinho quando há endereço (ex.: vindo do XML), mas respeita a escolha manual.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const addressOpen = manualOpen ?? hasAddress;

  const text = (field: keyof FormState) => ({
    value: form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setField(field, e.target.value),
  });

  return (
    <div className="space-y-7">
      {xml}

      <Group title="Nota fiscal">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Número da NF" required error={errors.nf_number}>
            <Input placeholder="000.000.000" autoComplete="off" {...text("nf_number")} />
          </Field>
          <Field label="CNPJ do remetente" required error={errors.sender_cnpj}>
            <Input placeholder="00.000.000/0000-00" autoComplete="off" {...text("sender_cnpj")} />
          </Field>
          <Field label="CNPJ/CPF do destinatário" required error={errors.receiver_cnpj}>
            <Input placeholder="00.000.000/0000-00" autoComplete="off" {...text("receiver_cnpj")} />
          </Field>
        </div>
      </Group>

      <Group title="Rota" hint="Os CEPs definem quais transportadoras atendem e o prazo.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="CEP de origem" required error={errors.origin_cep}>
            <Input
              inputMode="numeric"
              placeholder="00000-000"
              autoComplete="off"
              value={form.origin_cep}
              onChange={(e) => setField("origin_cep", maskCep(e.target.value))}
            />
          </Field>
          <Field label="CEP de destino" required error={errors.destination_cep}>
            <Input
              inputMode="numeric"
              placeholder="00000-000"
              autoComplete="off"
              value={form.destination_cep}
              onChange={(e) => setField("destination_cep", maskCep(e.target.value))}
            />
          </Field>
          <Field label="Coleta prevista" hint="Opcional">
            <Input type="date" {...text("collection_date")} />
          </Field>
        </div>

        <button
          type="button"
          onClick={() => setManualOpen(!addressOpen)}
          aria-expanded={addressOpen}
          className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform duration-(--dur-base)",
              addressOpen && "rotate-180",
            )}
          />
          {addressOpen ? "Ocultar endereços" : "Adicionar endereços completos (opcional)"}
        </button>

        <AnimatePresence initial={false}>
          {addressOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: duration.base, ease: ease.out }}
              className="overflow-hidden"
            >
              <div className="grid gap-6 pt-1 sm:grid-cols-2">
                {(["origin", "destination"] as const).map((side) => (
                  <div key={side} className="space-y-3">
                    <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      {side === "origin" ? "Endereço de coleta" : "Endereço de entrega"}
                    </p>
                    <div className="grid grid-cols-[1fr_6rem] gap-3">
                      <Field label="Logradouro">
                        <Input {...text(`${side}_street`)} />
                      </Field>
                      <Field label="Número">
                        <Input {...text(`${side}_number`)} />
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Complemento">
                        <Input {...text(`${side}_complement`)} />
                      </Field>
                      <Field label="Bairro">
                        <Input {...text(`${side}_district`)} />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Group>
    </div>
  );
}

/* ------------------------------------------------------------ etapa 2: carga */

interface CargaProps extends StepProps {
  mode: CargoMode;
  setMode: (m: CargoMode) => void;
  items: ItemForm[];
  updateItem: (i: number, field: keyof ItemForm, value: string) => void;
  addItem: () => void;
  removeItem: (i: number) => void;
  totals: QuotationTotals;
}

export function StepCarga({
  form,
  setField,
  errors,
  mode,
  setMode,
  items,
  updateItem,
  addItem,
  removeItem,
  totals,
}: CargaProps) {
  const num = (field: keyof FormState, step: string) => ({
    type: "number",
    inputMode: "decimal" as const,
    step,
    min: "0",
    value: form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setField(field, e.target.value),
  });

  return (
    <div className="space-y-7">
      <Group title="Condições do frete" hint="Deixe em “Qualquer” para receber todas as ofertas.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Modal" controlId="q-modal">
            <OptionalSelect
              id="q-modal"
              value={form.modal}
              onChange={(v) => setField("modal", v)}
              options={MODAL_LABELS}
            />
          </Field>
          <Field label="Tipo de operação" controlId="q-op">
            <OptionalSelect
              id="q-op"
              value={form.operation_type}
              onChange={(v) => setField("operation_type", v)}
              options={OPERATION_LABELS}
            />
          </Field>
          <Field label="Quem paga o frete" controlId="q-cond">
            <OptionalSelect
              id="q-cond"
              value={form.freight_condition}
              onChange={(v) => setField("freight_condition", v)}
              options={CONDITION_LABELS}
            />
          </Field>
        </div>
      </Group>

      <Group title="Carga">
        {/* Alternância entre informar totais ou detalhar item a item. */}
        <LayoutGroup id="cargo-mode">
          <div
            role="radiogroup"
            aria-label="Como informar a carga"
            className="inline-flex rounded-lg border bg-surface-sunken p-0.5"
          >
            {(
              [
                ["totais", "Informar totais"],
                ["itens", "Detalhar itens"],
              ] as const
            ).map(([value, label]) => {
              const active = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMode(value)}
                  className={cn(
                    "relative isolate rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="cargo-mode-pill"
                      transition={spring.snappy}
                      className="absolute inset-0 -z-10 rounded-md bg-background shadow-xs"
                    />
                  )}
                  {label}
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        <AnimatePresence mode="wait" initial={false}>
          {mode === "totais" ? (
            <motion.div
              key="totais"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: duration.base, ease: ease.out }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Field label="Peso total (kg)" required error={errors.weight}>
                  <Input placeholder="0,00" {...num("weight", "0.01")} />
                </Field>
                <Field label="Volumes" required error={errors.boxes}>
                  <Input placeholder="0" {...num("boxes", "1")} />
                </Field>
                <Field label="Cubagem (m³)" required error={errors.volume}>
                  <Input placeholder="0,000" {...num("volume", "0.001")} />
                </Field>
                <Field label="Valor da mercadoria (R$)" required error={errors.cargo_value}>
                  <Input placeholder="0,00" {...num("cargo_value", "0.01")} />
                </Field>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="itens"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: duration.base, ease: ease.out }}
              className="space-y-3"
            >
              <AnimatePresence initial={false}>
                {items.map((item, i) => (
                  <motion.div
                    key={i}
                    layout
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: duration.base, ease: ease.out }}
                    className="overflow-hidden"
                  >
                    <ItemCard
                      index={i}
                      item={item}
                      errors={errors}
                      onChange={(f, v) => updateItem(i, f, v)}
                      onRemove={() => removeItem(i)}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
              {errors.items && <p className="text-xs text-destructive">{errors.items}</p>}
              <Button type="button" variant="outline" size="sm" onClick={addItem}>
                <Plus /> Adicionar item
              </Button>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="text-xs text-muted-foreground">
          A transportadora cobra pelo maior valor entre o peso real e o cubado (cubagem ×{" "}
          {CUBAGE_FACTOR} kg/m³).
          {totals.cubageWeight > totals.weight && totals.weight > 0 && (
            <span className="font-medium text-foreground">
              {" "}
              Aqui vale o cubado: {kg(totals.billableWeight)}.
            </span>
          )}
        </p>
      </Group>
    </div>
  );
}

function ItemCard({
  index,
  item,
  errors,
  onChange,
  onRemove,
}: {
  index: number;
  item: ItemForm;
  errors: StepErrors;
  onChange: (field: keyof ItemForm, value: string) => void;
  onRemove: () => void;
}) {
  const err = (f: keyof ItemForm) => errors[`items.${index}.${f}`];
  const bind = (f: keyof ItemForm) => ({
    value: item[f],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(f, e.target.value),
  });
  const numeric = { type: "number", inputMode: "decimal" as const, min: "0" };

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-medium">
          <Package className="h-4 w-4 text-muted-foreground" /> Item {index + 1}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          aria-label={`Remover item ${index + 1}`}
        >
          <Trash2 /> Remover
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-6">
        <Field label="Descrição" required error={err("description")} className="sm:col-span-3">
          <Input placeholder="Ex.: caixa de papel A4" {...bind("description")} />
        </Field>
        <Field label="Código" className="sm:col-span-2">
          <Input {...bind("product_code")} />
        </Field>
        <Field label="Classe">
          <Input {...bind("product_class")} />
        </Field>
        <Field label="Qtd." required error={err("quantity")}>
          <Input {...numeric} step="0.001" {...bind("quantity")} />
        </Field>
        <Field label="Valor un. (R$)" required error={err("unit_value")} className="sm:col-span-2">
          <Input {...numeric} step="0.01" {...bind("unit_value")} />
        </Field>
        <Field label="Peso un. (kg)" required error={err("weight")} className="sm:col-span-3">
          <Input {...numeric} step="0.001" {...bind("weight")} />
        </Field>
        <Field label="Largura (m)" className="sm:col-span-2">
          <Input {...numeric} step="0.001" {...bind("width")} />
        </Field>
        <Field label="Altura (m)" className="sm:col-span-2">
          <Input {...numeric} step="0.001" {...bind("height")} />
        </Field>
        <Field label="Profundidade (m)" className="sm:col-span-2">
          <Input {...numeric} step="0.001" {...bind("depth")} />
        </Field>
        <Field label="Observação" className="sm:col-span-6">
          <Input {...bind("notes")} />
        </Field>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- etapa 3: revisão */

function ReviewBlock({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        <Button type="button" variant="ghost" size="sm" className="h-7" onClick={onEdit}>
          <Pencil /> Editar
        </Button>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">{children}</dl>
    </section>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="truncate text-sm">{children || "—"}</dd>
    </div>
  );
}

export function StepRevisao({
  form,
  items,
  mode,
  totals,
  goTo,
  error,
}: {
  form: FormState;
  items: ItemForm[];
  mode: CargoMode;
  totals: QuotationTotals;
  goTo: (step: number) => void;
  error: string;
}) {
  const addr = (s: "origin" | "destination") =>
    form[`${s}_street`]
      ? `${form[`${s}_street`]}, ${form[`${s}_number`] || "s/n"}${form[`${s}_district`] ? ` · ${form[`${s}_district`]}` : ""}`
      : "";
  return (
    <div className="space-y-4">
      <ReviewBlock title="Nota e rota" onEdit={() => goTo(0)}>
        <Item label="NF">{form.nf_number}</Item>
        <Item label="Remetente">{form.sender_cnpj}</Item>
        <Item label="Destinatário">{form.receiver_cnpj}</Item>
        <Item label="Origem">
          <span className="num">{form.origin_cep}</span>
        </Item>
        <Item label="Destino">
          <span className="num">{form.destination_cep}</span>
        </Item>
        <Item label="Coleta">
          {form.collection_date ? form.collection_date.split("-").reverse().join("/") : ""}
        </Item>
        {(addr("origin") || addr("destination")) && (
          <>
            <Item label="Coleta em">{addr("origin")}</Item>
            <Item label="Entrega em">{addr("destination")}</Item>
          </>
        )}
      </ReviewBlock>

      <ReviewBlock title="Carga" onEdit={() => goTo(1)}>
        <Item label="Modal">{MODAL_LABELS[form.modal] ?? "Qualquer"}</Item>
        <Item label="Operação">{OPERATION_LABELS[form.operation_type] ?? "Qualquer"}</Item>
        <Item label="Frete">{form.freight_condition || "Qualquer"}</Item>
        <Item label="Peso real">
          <span className="num">{kg(totals.weight)}</span>
        </Item>
        <Item label="Cubagem">
          <span className="num">{m3(totals.volume)}</span>
        </Item>
        <Item label="Volumes">
          <span className="num">{totals.boxes}</span>
        </Item>
        <Item label="Mercadoria">
          <span className="num">{fmtCurr(totals.cargoValue)}</span>
        </Item>
        <Item label="Peso faturável">
          <span className="num font-semibold">{kg(totals.billableWeight)}</span>
        </Item>
        {mode === "itens" && (
          <Item label="Itens">
            {items.length} {items.length === 1 ? "item" : "itens"}
          </Item>
        )}
      </ReviewBlock>

      <AnimatePresence>
        {error && (
          <motion.p
            role="alert"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ----------------------------------------------------------- resumo lateral */

export function QuoteSummary({
  form,
  totals,
  mode,
  itemsCount,
}: {
  form: FormState;
  totals: QuotationTotals;
  mode: CargoMode;
  itemsCount: number;
}) {
  const hasRoute = form.origin_cep || form.destination_cep;
  const Row = ({ label, value }: { label: string; value: ReactNode }) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="num truncate text-right font-medium">{value}</span>
    </div>
  );
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">Resumo</p>

      <div className="mt-3 flex items-center gap-2 text-sm">
        <span className={cn("num font-medium", !form.origin_cep && "text-muted-foreground")}>
          {form.origin_cep || "Origem"}
        </span>
        <span className="relative h-px flex-1 bg-border">
          <motion.span
            className="absolute inset-0 origin-left bg-primary"
            initial={false}
            animate={{ scaleX: form.origin_cep && form.destination_cep ? 1 : 0 }}
            transition={{ duration: duration.slow, ease: ease.out }}
          />
        </span>
        <ArrowRight
          className={cn("h-3.5 w-3.5", hasRoute ? "text-primary" : "text-muted-foreground")}
        />
        <span className={cn("num font-medium", !form.destination_cep && "text-muted-foreground")}>
          {form.destination_cep || "Destino"}
        </span>
      </div>

      <div className="mt-3 divide-y">
        <Row label="NF" value={form.nf_number || "—"} />
        <Row label="Peso real" value={totals.weight ? kg(totals.weight) : "—"} />
        <Row label="Cubagem" value={totals.volume ? m3(totals.volume) : "—"} />
        <Row label="Mercadoria" value={totals.cargoValue ? fmtCurr(totals.cargoValue) : "—"} />
        {mode === "itens" && <Row label="Itens" value={itemsCount} />}
      </div>

      <div className="mt-3 rounded-md bg-primary-subtle px-3 py-2.5">
        <p className="text-2xs font-medium uppercase tracking-wider text-primary">Peso faturável</p>
        <motion.p
          key={totals.billableWeight}
          initial={{ opacity: 0.4 }}
          animate={{ opacity: 1 }}
          className="num text-lg font-semibold"
        >
          {totals.billableWeight ? kg(totals.billableWeight) : "—"}
        </motion.p>
      </div>
    </div>
  );
}
