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

describe("detectFiscalType", () => {
  it("reconhece NF-e e CT-e pelo elemento raiz", async () => {
    const { detectFiscalType } = await import("../fiscal");
    expect(detectFiscalType('<?xml version="1.0"?><nfeProc versao="4.00"><NFe>')).toBe("NFE");
    expect(detectFiscalType('<?xml version="1.0"?><cteProc versao="4.00"><CTe>')).toBe("CTE");
    expect(detectFiscalType("<html><body>nada</body></html>")).toBeNull();
  });
});
