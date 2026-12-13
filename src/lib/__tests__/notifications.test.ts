import { describe, expect, it } from "vitest";
import { formatNotificationDate, notificationTypeLabel } from "../notifications";

describe("notifications", () => {
  it("traduz o tipo da notificação", () => {
    expect(notificationTypeLabel("ATRASO")).toBe("Atraso");
    expect(notificationTypeLabel("POD")).toBe("Comprovante");
    expect(notificationTypeLabel("OUTRO")).toBe("OUTRO");
  });

  it("formata a data para pt-BR", () => {
    expect(formatNotificationDate("2026-12-13T10:30:00-03:00")).toContain("13/12/2026");
  });
});
