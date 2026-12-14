/** Formatos de fatura trocados com a API. */

export interface InvoiceItem {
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

export interface InvoicePayment {
  id: string;
  paid_at: string;
  amount: number;
  method: string;
  reference: string | null;
  notes: string | null;
  created_at: string;
}

export interface InvoiceListItem {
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

export interface Invoice extends InvoiceListItem {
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

export interface InvoiceSummary {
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

export interface ContractItem {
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

export interface InvoiceFormItem {
  contract_id: string;
  charged_value: string;
  approved_value: string;
  cte_number: string;
  notes: string;
}

export interface InvoiceForm {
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
