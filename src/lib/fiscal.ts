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

/**
 * Descobre se o XML é NF-e ou CT-e pelo conteúdo, para a pessoa não precisar
 * escolher o tipo de cada arquivo. `null` quando não é nenhum dos dois.
 */
export function detectFiscalType(xml: string): "NFE" | "CTE" | null {
  const head = xml.slice(0, 4000);
  if (/<(cteProc|CTe)[\s>]/.test(head)) return "CTE";
  if (/<(nfeProc|NFe)[\s>]/.test(head)) return "NFE";
  return null;
}
