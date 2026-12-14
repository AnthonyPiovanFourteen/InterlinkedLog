import { describe, expect, it } from "vitest";
import { isExpiringSoon, isLate, isMissingCte } from "../attention";

const today = new Date(2026, 11, 14); // 14/12/2026

describe("isExpiringSoon", () => {
  it("pega cotações válidas que vencem em até 2 dias", () => {
    expect(isExpiringSoon({ status: "VALIDA", valid_until: "2026-12-14" }, today)).toBe(true);
    expect(isExpiringSoon({ status: "VALIDA", valid_until: "2026-12-16" }, today)).toBe(true);
    expect(isExpiringSoon({ status: "VALIDA", valid_until: "2026-12-17" }, today)).toBe(false);
  });

  it("ignora vencidas e não válidas", () => {
    expect(isExpiringSoon({ status: "VALIDA", valid_until: "2026-12-13" }, today)).toBe(false);
    expect(isExpiringSoon({ status: "CONTRATADA", valid_until: "2026-12-14" }, today)).toBe(false);
  });

  it("vira o mês corretamente", () => {
    const eom = new Date(2026, 11, 31);
    expect(isExpiringSoon({ status: "VALIDA", valid_until: "2027-01-02" }, eom)).toBe(true);
  });
});

describe("isLate", () => {
  const ev = (title: string, date: string) => ({ title, date, time: "08:00" });

  it("conta o prazo a partir da coleta", () => {
    const cargo = { status: "Em Trânsito", deadline: 3, events: [ev("Coletado", "2026-12-10")] };
    expect(isLate(cargo, today)).toBe(true); // venceu em 13/12
    expect(isLate({ ...cargo, deadline: 4 }, today)).toBe(false); // vence hoje
  });

  it("não marca entregue nem carga sem coleta", () => {
    expect(
      isLate({ status: "Entregue", deadline: 1, events: [ev("Coletado", "2026-12-01")] }, today),
    ).toBe(false);
    expect(
      isLate(
        { status: "Agendado", deadline: 1, events: [ev("Coleta Agendada", "2026-12-01")] },
        today,
      ),
    ).toBe(false);
  });
});

describe("isMissingCte", () => {
  it("só conta contratações em andamento sem CT-e", () => {
    expect(isMissingCte({ status: "Coletado", cte_number: null })).toBe(true);
    expect(isMissingCte({ status: "Coletado", cte_number: "123" })).toBe(false);
    expect(isMissingCte({ status: "Cancelado", cte_number: null })).toBe(false);
  });
});
