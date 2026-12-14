/**
 * Regras de apresentação do rastreio: em que etapa do fluxo a carga está e
 * se a entrega cumpriu o prazo. Os status vêm de Contract (backend).
 */

export interface TrackingEventLike {
  title: string;
  date: string;
  time: string;
}

export const DELIVERY_STEPS = [
  { id: "contratado", label: "Contratado", description: "Frete fechado" },
  { id: "coleta", label: "Coleta", description: "Retirada na origem" },
  { id: "transito", label: "Em trânsito", description: "A caminho do destino" },
  { id: "entrega", label: "Entrega", description: "Saiu para entrega" },
];

/**
 * Índice da etapa atual em DELIVERY_STEPS. Etapas anteriores contam como
 * concluídas; `DELIVERY_STEPS.length` significa tudo concluído (entregue).
 * `null` para contratações canceladas: não há fluxo a mostrar.
 */
export function deliveryStage(status: string): number | null {
  switch (status) {
    case "Cancelado":
    case "Cancelada":
      return null;
    case "Agendado":
    case "Coleta Agendada":
      return 1;
    case "Coletado":
    case "Em Trânsito":
    case "Unidade de Distribuição":
      return 2;
    case "Saiu para Entrega":
      return 3;
    case "Entregue":
      return DELIVERY_STEPS.length;
    default:
      return 1;
  }
}

/** Status em que ainda faz sentido cancelar a contratação. */
export function isCancellable(status: string) {
  return !["Cancelado", "Cancelada", "Entregue"].includes(status);
}

export type EventKind = "delivered" | "incident" | "progress";

export function eventKind(title: string): EventKind {
  const t = title.toLowerCase();
  if (t.includes("entregue")) return "delivered";
  if (t.includes("ocorrência") || t.includes("ocorrencia")) return "incident";
  return "progress";
}

/** Dias entre "Coletado" e "Entregue", comparados ao prazo contratado. */
export function computeDelivery(events: TrackingEventLike[], deadline: number) {
  const coletado = events.find((e) => e.title.toLowerCase().includes("coletado"));
  const entregue = events.find((e) => eventKind(e.title) === "delivered");
  if (!coletado || !entregue) return null;

  const start = new Date(`${coletado.date}T${coletado.time || "00:00"}`);
  const end = new Date(`${entregue.date}T${entregue.time || "00:00"}`);
  const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000));
  return { days, deadline, onTime: days <= deadline };
}

/** "2026-12-13" + "10:30" → "13/12 · 10:30". */
export function fmtEventWhen(date: string, time: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  const d = m ? `${m[3]}/${m[2]}` : date;
  return time ? `${d} · ${time}` : d;
}

/** Ordem cronológica (mais antigo primeiro), sem depender da ordem da API. */
export function sortEvents<T extends TrackingEventLike>(events: T[]): T[] {
  const key = (e: T) => `${e.date}T${e.time || "00:00"}`;
  return [...events].sort((a, b) => key(a).localeCompare(key(b)));
}
