export const invoiceStatusLabels: Record<string, string> = {
  RECEBIDA: "Recebida",
  EM_CONFERENCIA: "Em conferência",
  APROVADA: "Aprovada",
  CONTESTADA: "Contestada",
  PAGA: "Paga",
  CANCELADA: "Cancelada",
};

export const paymentMethodLabels: Record<string, string> = {
  PIX: "PIX",
  BOLETO: "Boleto",
  TRANSFERENCIA: "Transferência",
  DINHEIRO: "Dinheiro",
  OUTRO: "Outro",
};

export function invoiceStatusLabel(status: string): string {
  return invoiceStatusLabels[status] ?? status;
}

export function paymentMethodLabel(method: string | null | undefined): string {
  if (!method) return "—";
  return paymentMethodLabels[method] ?? method;
}

export function remainingInvoiceAmount(invoice: {
  approved_total: number;
  paid_total: number;
}): number {
  return Math.max(0, Math.round((invoice.approved_total - invoice.paid_total) * 100) / 100);
}

export function localDateISO(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isInvoiceOverdue(
  invoice: { status: string; due_date: string },
  today: Date = new Date(),
): boolean {
  if (invoice.status === "PAGA" || invoice.status === "CANCELADA") return false;
  return invoice.due_date < localDateISO(today);
}
