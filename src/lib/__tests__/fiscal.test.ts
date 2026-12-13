import { describe, expect, it } from "vitest";
import { fiscalStatusLabel, fiscalTypeLabel, shortAccessKey } from "../fiscal";

describe("fiscal", () => {
  it("traduz tipo e status", () => {
    expect(fiscalTypeLabel("NFE")).toBe("NF-e");
    expect(fiscalTypeLabel("CTE")).toBe("CT-e");
    expect(fiscalStatusLabel("AUTORIZADA")).toBe("Autorizada");
    expect(fiscalStatusLabel("CANCELADA")).toBe("Cancelada");
  });

  it("encurta a chave de acesso preservando início e fim", () => {
    const key = "35261212345678000199550010000001231000001234";
    expect(shortAccessKey(key)).toBe("35261212…001234");
  });

  it("não altera chaves curtas", () => {
    expect(shortAccessKey("123")).toBe("123");
  });
});
