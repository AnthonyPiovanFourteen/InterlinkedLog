/**
 * O que pede ação hoje. Regras puras, sem rede, para o Painel e para os
 * filtros das listas usarem o mesmo critério.
 */
import { localDateISO } from "./invoices";
import { sortEvents, type TrackingEventLike } from "./tracking";

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return localDateISO(new Date(y, m - 1, d + days));
}

/** Cotação válida que vence entre hoje e `withinDays` dias. */
export function isExpiringSoon(
  q: { status: string; valid_until: string },
  today: Date = new Date(),
  withinDays = 2,
) {
  if (q.status !== "VALIDA" || !q.valid_until) return false;
  const t = localDateISO(today);
  const until = q.valid_until.slice(0, 10);
  return until >= t && until <= addDays(t, withinDays);
}

/**
 * Carga atrasada: coletada há mais dias do que o prazo contratado e ainda não
 * entregue. Sem evento de coleta não há como contar o prazo — não é atraso.
 */
export function isLate(
  cargo: { status: string; deadline: number; events: TrackingEventLike[] },
  today: Date = new Date(),
) {
  if (cargo.status === "Entregue" || cargo.status === "Cancelado") return false;
  const collected = sortEvents(cargo.events).find((e) =>
    e.title.toLowerCase().includes("coletado"),
  );
  if (!collected) return false;
  return localDateISO(today) > addDays(collected.date.slice(0, 10), cargo.deadline);
}

/** Contratação em andamento que ainda não tem CT-e registrado. */
export function isMissingCte(c: { status: string; cte_number: string | null }) {
  return !c.cte_number && c.status !== "Cancelado" && c.status !== "Entregue";
}
