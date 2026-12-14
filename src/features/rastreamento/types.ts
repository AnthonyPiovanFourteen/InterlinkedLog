/** Formatos de rastreio trocados com a API (GET /tracking). */

export interface TrackingEvent {
  id: string;
  title: string;
  date: string;
  time: string;
  observation: string;
}

export interface TrackedCargo {
  contract_id: string;
  nf_number: string;
  carrier_name: string;
  origin_city: string;
  destination_city: string;
  status: string;
  deadline: number;
  has_pod: boolean;
  pod_name: string | null;
  pod_uploaded_at: string | null;
  events: TrackingEvent[];
}

/** Títulos sugeridos ao registrar um evento manualmente. */
export const PREDEFINED_EVENTS = [
  "Coleta Agendada",
  "Coletado",
  "Em Rota",
  "Em Transferência",
  "Chegou ao Destino",
  "Saiu para Entrega",
  "Entregue",
  "Ocorrência",
];
