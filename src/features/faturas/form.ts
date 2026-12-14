import type { Invoice, InvoiceForm } from "./types";

export function todayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function fmtDay(value: string | null | undefined): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function blankForm(): InvoiceForm {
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

export function formFromInvoice(invoice: Invoice): InvoiceForm {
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
