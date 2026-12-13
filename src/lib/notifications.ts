export const notificationTypeLabels: Record<string, string> = {
  RASTREIO: "Rastreio",
  ENTREGA: "Entrega",
  ATRASO: "Atraso",
  POD: "Comprovante",
};

export function notificationTypeLabel(type: string): string {
  return notificationTypeLabels[type] ?? type;
}

export function formatNotificationDate(value: string): string {
  return new Date(value).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}
