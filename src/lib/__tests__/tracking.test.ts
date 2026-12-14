import { describe, expect, it } from "vitest";
import {
  DELIVERY_STEPS,
  computeDelivery,
  deliveryStage,
  eventKind,
  fmtEventWhen,
  isCancellable,
} from "../tracking";

describe("deliveryStage", () => {
  it("coloca o agendado na etapa de coleta", () => {
    expect(deliveryStage("Agendado")).toBe(1);
  });

  it("trata coletado e unidade de distribuição como em trânsito", () => {
    expect(deliveryStage("Coletado")).toBe(2);
    expect(deliveryStage("Unidade de Distribuição")).toBe(2);
  });

  it("marca tudo concluído quando entregue", () => {
    expect(deliveryStage("Entregue")).toBe(DELIVERY_STEPS.length);
  });

  it("não mostra fluxo para cancelado", () => {
    expect(deliveryStage("Cancelado")).toBeNull();
  });
});

describe("isCancellable", () => {
  it("não permite cancelar o que já terminou", () => {
    expect(isCancellable("Entregue")).toBe(false);
    expect(isCancellable("Cancelado")).toBe(false);
    expect(isCancellable("Em Trânsito")).toBe(true);
  });
});

describe("eventKind", () => {
  it("reconhece ocorrência com e sem acento", () => {
    expect(eventKind("Ocorrência na entrega")).toBe("incident");
    expect(eventKind("Ocorrencia")).toBe("incident");
    expect(eventKind("Entregue")).toBe("delivered");
    expect(eventKind("Em Rota")).toBe("progress");
  });
});

describe("computeDelivery", () => {
  it("compara os dias de coleta a entrega com o prazo", () => {
    const r = computeDelivery(
      [
        { title: "Coletado", date: "2026-12-01", time: "08:00" },
        { title: "Entregue", date: "2026-12-04", time: "08:00" },
      ],
      2,
    );
    expect(r).toEqual({ days: 3, deadline: 2, onTime: false });
  });

  it("retorna null sem coleta e entrega", () => {
    expect(computeDelivery([{ title: "Coletado", date: "2026-12-01", time: "" }], 2)).toBeNull();
  });
});

describe("fmtEventWhen", () => {
  it("formata data e hora curtas", () => {
    expect(fmtEventWhen("2026-12-13", "10:30")).toBe("13/12 · 10:30");
    expect(fmtEventWhen("2026-12-13", "")).toBe("13/12");
  });
});

describe("sortEvents", () => {
  it("ordena por data e hora", async () => {
    const { sortEvents } = await import("../tracking");
    const out = sortEvents([
      { title: "B", date: "2026-12-05", time: "10:00" },
      { title: "A", date: "2026-12-05", time: "08:00" },
      { title: "C", date: "2026-12-06", time: "" },
    ]);
    expect(out.map((e) => e.title)).toEqual(["A", "B", "C"]);
  });
});
