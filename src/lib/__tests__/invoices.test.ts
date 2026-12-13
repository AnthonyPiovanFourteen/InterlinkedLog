import { describe, expect, it } from "vitest";
import {
  invoiceStatusLabel,
  isInvoiceOverdue,
  paymentMethodLabel,
  remainingInvoiceAmount,
} from "../invoices";

describe("invoices", () => {
  it("traduz os status e formas de pagamento", () => {
    expect(invoiceStatusLabel("EM_CONFERENCIA")).toBe("Em conferência");
    expect(invoiceStatusLabel("PAGA")).toBe("Paga");
    expect(paymentMethodLabel("BOLETO")).toBe("Boleto");
    expect(paymentMethodLabel(null)).toBe("—");
  });

  it("calcula o saldo restante sem ficar negativo", () => {
    expect(remainingInvoiceAmount({ approved_total: 100, paid_total: 40 })).toBe(60);
    expect(remainingInvoiceAmount({ approved_total: 100, paid_total: 120 })).toBe(0);
  });

  it("identifica vencimento apenas em faturas abertas", () => {
    const today = new Date(2026, 11, 13, 12, 0, 0);

    expect(isInvoiceOverdue({ status: "APROVADA", due_date: "2026-12-10" }, today)).toBe(true);
    expect(isInvoiceOverdue({ status: "PAGA", due_date: "2026-12-10" }, today)).toBe(false);
    expect(isInvoiceOverdue({ status: "CANCELADA", due_date: "2026-12-10" }, today)).toBe(false);
    expect(isInvoiceOverdue({ status: "RECEBIDA", due_date: "2026-12-20" }, today)).toBe(false);
  });
});
