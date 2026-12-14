import { computeQuotationTotals, type QuotationTotals } from "@/lib/quotation";

/** Fator de cubagem usado pelo backend (kg por m³). */
export const CUBAGE_FACTOR = 300;

export const initialForm = {
  nf_number: "",
  sender_cnpj: "",
  receiver_cnpj: "",
  origin_cep: "",
  destination_cep: "",
  collection_date: "",
  modal: "",
  operation_type: "",
  freight_condition: "",
  origin_street: "",
  origin_number: "",
  origin_complement: "",
  origin_district: "",
  destination_street: "",
  destination_number: "",
  destination_complement: "",
  destination_district: "",
  weight: "",
  boxes: "",
  volume: "",
  cargo_value: "",
};

export type FormState = typeof initialForm;

export interface ItemForm {
  description: string;
  product_code: string;
  product_class: string;
  quantity: string;
  unit_value: string;
  weight: string;
  width: string;
  height: string;
  depth: string;
  notes: string;
}

/** Como a carga é informada: totais prontos ou item a item (calcula a cubagem). */
export type CargoMode = "totais" | "itens";

export function emptyItem(): ItemForm {
  return {
    description: "",
    product_code: "",
    product_class: "",
    quantity: "1",
    unit_value: "",
    weight: "",
    width: "",
    height: "",
    depth: "",
    notes: "",
  };
}

export function numberOrZero(value: string): number {
  return Number(value) || 0;
}

export function optionalNumber(value: string): number | undefined {
  return value.trim() === "" ? undefined : Number(value);
}

/** Digita "86010000" e vê "86010-000". */
export function maskCep(value: string): string {
  const d = value.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export function computeItemTotals(items: ItemForm[]): QuotationTotals {
  return computeQuotationTotals(
    items.map((item) => ({
      quantity: numberOrZero(item.quantity),
      unitValue: numberOrZero(item.unit_value),
      weight: numberOrZero(item.weight),
      width: optionalNumber(item.width),
      height: optionalNumber(item.height),
      depth: optionalNumber(item.depth),
    })),
    CUBAGE_FACTOR,
  );
}

/** Totais da carga no modo escolhido, já com o peso faturável estimado. */
export function cargoTotals(form: FormState, items: ItemForm[], mode: CargoMode): QuotationTotals {
  if (mode === "itens") return computeItemTotals(items);
  const weight = numberOrZero(form.weight);
  const volume = numberOrZero(form.volume);
  const cubageWeight = Math.round(volume * CUBAGE_FACTOR * 100) / 100;
  return {
    weight,
    boxes: numberOrZero(form.boxes),
    volume,
    cargoValue: numberOrZero(form.cargo_value),
    cubageWeight,
    billableWeight: Math.max(weight, cubageWeight),
  };
}

export type StepErrors = Record<string, string>;

const filled = (v: string) => v.trim() !== "";

/** Erros de UMA etapa. Chaves de item: "items.0.description". */
export function validateStep(
  step: number,
  form: FormState,
  items: ItemForm[],
  mode: CargoMode,
): StepErrors {
  const e: StepErrors = {};
  if (step === 0) {
    if (!filled(form.nf_number)) e.nf_number = "Informe o número da NF.";
    if (!filled(form.sender_cnpj)) e.sender_cnpj = "Informe o CNPJ do remetente.";
    if (!filled(form.receiver_cnpj)) e.receiver_cnpj = "Informe o CNPJ/CPF do destinatário.";
    if (form.origin_cep.replace(/\D/g, "").length !== 8) e.origin_cep = "CEP com 8 dígitos.";
    if (form.destination_cep.replace(/\D/g, "").length !== 8)
      e.destination_cep = "CEP com 8 dígitos.";
  }
  if (step === 1) {
    if (mode === "totais") {
      if (!(numberOrZero(form.weight) > 0)) e.weight = "Informe o peso.";
      if (!(numberOrZero(form.boxes) > 0)) e.boxes = "Pelo menos 1 volume.";
      if (!filled(form.volume) || numberOrZero(form.volume) < 0)
        e.volume = "Informe a cubagem (0 se não souber).";
      if (!filled(form.cargo_value)) e.cargo_value = "Informe o valor da mercadoria.";
    } else {
      if (items.length === 0) e.items = "Adicione pelo menos um item.";
      items.forEach((it, i) => {
        if (!filled(it.description)) e[`items.${i}.description`] = "Descreva o item.";
        if (!(numberOrZero(it.quantity) > 0)) e[`items.${i}.quantity`] = "Maior que zero.";
        if (!filled(it.unit_value)) e[`items.${i}.unit_value`] = "Informe o valor.";
        if (!filled(it.weight)) e[`items.${i}.weight`] = "Informe o peso.";
      });
    }
  }
  return e;
}

/** Corpo do POST /quotations — mesmo formato que a tela antiga enviava. */
export function buildPayload(
  form: FormState,
  items: ItemForm[],
  mode: CargoMode,
): Record<string, unknown> {
  const useItems = mode === "itens" && items.length > 0;
  const totals = cargoTotals(form, items, mode);
  const orNull = (v: string) => v || null;

  const payload: Record<string, unknown> = {
    ...form,
    // A tela mostra "86010-000"; a API recebe só os dígitos (como no XML).
    origin_cep: form.origin_cep.replace(/\D/g, ""),
    destination_cep: form.destination_cep.replace(/\D/g, ""),
    collection_date: orNull(form.collection_date),
    modal: orNull(form.modal),
    operation_type: orNull(form.operation_type),
    freight_condition: orNull(form.freight_condition),
    origin_street: orNull(form.origin_street),
    origin_number: orNull(form.origin_number),
    origin_complement: orNull(form.origin_complement),
    origin_district: orNull(form.origin_district),
    destination_street: orNull(form.destination_street),
    destination_number: orNull(form.destination_number),
    destination_complement: orNull(form.destination_complement),
    destination_district: orNull(form.destination_district),
    weight: totals.weight,
    boxes: totals.boxes,
    volume: totals.volume,
    cargo_value: totals.cargoValue,
  };

  if (useItems) {
    payload.items = items.map((item) => ({
      description: item.description,
      product_code: item.product_code || null,
      product_class: item.product_class || null,
      quantity: numberOrZero(item.quantity),
      unit_value: numberOrZero(item.unit_value),
      weight: numberOrZero(item.weight),
      width: optionalNumber(item.width),
      height: optionalNumber(item.height),
      depth: optionalNumber(item.depth),
      notes: item.notes || null,
    }));
  }
  return payload;
}

export const MODAL_LABELS: Record<string, string> = {
  rod: "Rodoviário",
  aer: "Aéreo",
  flu: "Fluvial",
  fer: "Ferroviário",
};

export const OPERATION_LABELS: Record<string, string> = {
  remessa: "Remessa",
  recebimento: "Recebimento",
  transferencia: "Transferência",
  cotacao: "Cotação",
  ecommerce: "E-commerce",
  outros: "Outros",
};

export const CONDITION_LABELS: Record<string, string> = {
  CIF: "CIF — remetente paga",
  FOB: "FOB — destinatário paga",
};
