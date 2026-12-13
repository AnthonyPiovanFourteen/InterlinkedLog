export const fiscalTypeLabels: Record<string, string> = {
  NFE: "NF-e",
  CTE: "CT-e",
};

export const fiscalStatusLabels: Record<string, string> = {
  AUTORIZADA: "Autorizada",
  CANCELADA: "Cancelada",
  INUTILIZADA: "Inutilizada",
  DESCONHECIDA: "Desconhecida",
};

export function fiscalTypeLabel(type: string): string {
  return fiscalTypeLabels[type] ?? type;
}

export function fiscalStatusLabel(status: string): string {
  return fiscalStatusLabels[status] ?? status;
}

export function shortAccessKey(key: string): string {
  if (key.length <= 16) return key;
  return `${key.slice(0, 8)}…${key.slice(-6)}`;
}
