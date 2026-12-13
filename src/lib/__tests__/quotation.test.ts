import { describe, expect, it } from "vitest";
import { computeQuotationTotals } from "../quotation";

describe("quotation totals", () => {
  it("calcula peso, volume, valor, volumes e cubagem a partir dos itens", () => {
    const totals = computeQuotationTotals([
      {
        quantity: 2,
        unitValue: 500,
        weight: 5,
        width: 1,
        height: 1,
        depth: 1,
      },
    ]);

    expect(totals.weight).toBe(10);
    expect(totals.boxes).toBe(2);
    expect(totals.volume).toBe(2);
    expect(totals.cargoValue).toBe(1000);
    expect(totals.cubageWeight).toBe(600);
    expect(totals.billableWeight).toBe(600);
  });

  it("usa o volume informado quando não há dimensões", () => {
    const totals = computeQuotationTotals([
      { quantity: 1, unitValue: 100, weight: 10, volume: 0.5 },
    ]);

    expect(totals.volume).toBe(0.5);
    expect(totals.cubageWeight).toBe(150);
    expect(totals.billableWeight).toBe(150);
  });

  it("mantém o peso real quando ele é maior que o cubado", () => {
    const totals = computeQuotationTotals([
      { quantity: 1, unitValue: 100, weight: 500, width: 0.5, height: 0.5, depth: 0.5 },
    ]);

    expect(totals.cubageWeight).toBe(37.5);
    expect(totals.billableWeight).toBe(500);
  });

  it("retorna zero sem itens", () => {
    expect(computeQuotationTotals([])).toEqual({
      weight: 0,
      boxes: 0,
      volume: 0,
      cargoValue: 0,
      cubageWeight: 0,
      billableWeight: 0,
    });
  });
});
