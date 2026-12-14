import { describe, expect, it } from "vitest";
import { buildPayload, cargoTotals, emptyItem, initialForm, maskCep, validateStep } from "../form";

const step0Ok = {
  ...initialForm,
  nf_number: "123",
  sender_cnpj: "11.111.111/0001-11",
  receiver_cnpj: "22.222.222/0001-22",
  origin_cep: "17500-000",
  destination_cep: "86010000",
};

describe("maskCep", () => {
  it("formata enquanto digita e descarta o excesso", () => {
    expect(maskCep("8601")).toBe("8601");
    expect(maskCep("86010000")).toBe("86010-000");
    expect(maskCep("86010-0001234")).toBe("86010-000");
  });
});

describe("validateStep", () => {
  it("exige NF, documentos e CEPs completos na primeira etapa", () => {
    const e = validateStep(0, { ...initialForm, origin_cep: "1750" }, [], "totais");
    expect(Object.keys(e).sort()).toEqual(
      ["destination_cep", "nf_number", "origin_cep", "receiver_cnpj", "sender_cnpj"].sort(),
    );
    expect(validateStep(0, step0Ok, [], "totais")).toEqual({});
  });

  it("aceita cubagem zero, mas não peso zero, no modo totais", () => {
    const e = validateStep(
      1,
      { ...step0Ok, weight: "0", boxes: "2", volume: "0", cargo_value: "100" },
      [],
      "totais",
    );
    expect(Object.keys(e)).toEqual(["weight"]);
  });

  it("valida cada item no modo detalhado", () => {
    const e = validateStep(1, step0Ok, [emptyItem()], "itens");
    expect(e["items.0.description"]).toBeDefined();
    expect(e["items.0.weight"]).toBeDefined();
    expect(e["items.0.quantity"]).toBeUndefined();
  });
});

describe("cargoTotals", () => {
  it("usa o maior entre peso real e cubado no modo totais", () => {
    const t = cargoTotals({ ...initialForm, weight: "10", volume: "0.1" }, [], "totais");
    expect(t.cubageWeight).toBe(30);
    expect(t.billableWeight).toBe(30);
  });
});

describe("buildPayload", () => {
  it("só envia itens no modo detalhado", () => {
    const item = { ...emptyItem(), description: "Caixa", unit_value: "10", weight: "2" };
    const withTotals = buildPayload({ ...step0Ok, weight: "5" }, [item], "totais");
    expect(withTotals.items).toBeUndefined();
    expect(withTotals.weight).toBe(5);

    const withItems = buildPayload(step0Ok, [item], "itens");
    expect(withItems.items).toHaveLength(1);
    expect(withItems.weight).toBe(2);
    expect(withItems.modal).toBeNull();
  });
});

describe("buildPayload · CEP", () => {
  it("envia o CEP só com dígitos", () => {
    const p = buildPayload({ ...step0Ok, origin_cep: "17500-000" }, [], "totais");
    expect(p.origin_cep).toBe("17500000");
    expect(p.destination_cep).toBe("86010000");
  });
});
