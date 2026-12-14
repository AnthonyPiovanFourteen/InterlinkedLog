import { describe, expect, it } from "vitest";
import { diffAuditValues, entityLabel, formatAuditValue, parseAuditValues } from "../audit";

describe("parseAuditValues", () => {
  it("aceita objeto, texto JSON e nulo", () => {
    expect(parseAuditValues({ a: 1 })).toEqual({ a: 1 });
    expect(parseAuditValues('{"a":1}')).toEqual({ a: 1 });
    expect(parseAuditValues(null)).toBeNull();
    expect(parseAuditValues("texto solto")).toEqual({ valor: "texto solto" });
  });
});

describe("diffAuditValues", () => {
  it("classifica e ordena: alterados, adicionados, removidos, iguais", () => {
    const rows = diffAuditValues(
      { status: "Ativa", name: "X", old: 1 },
      { status: "Inativa", name: "X", novo: 2 },
    );
    expect(rows.map((r) => [r.key, r.kind])).toEqual([
      ["status", "changed"],
      ["novo", "added"],
      ["old", "removed"],
      ["name", "same"],
    ]);
  });

  it("trata criação (sem valores antigos) como tudo adicionado", () => {
    expect(diffAuditValues(null, { a: 1 })[0].kind).toBe("added");
  });
});

describe("rótulos", () => {
  it("traduz entidades conhecidas e humaniza as demais", () => {
    expect(entityLabel("fiscal_document")).toBe("Documento fiscal");
    expect(entityLabel("tracking_event")).toBe("Tracking event");
    expect(formatAuditValue(null)).toBe("vazio");
    expect(formatAuditValue(true)).toBe("sim");
  });
});
