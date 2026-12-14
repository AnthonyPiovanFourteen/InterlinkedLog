/**
 * Comparação entre os valores antigos e novos de um registro de auditoria.
 * A API manda cada lado como objeto ou como texto JSON (ou nulo).
 */

export type AuditValues = Record<string, unknown>;

export function parseAuditValues(raw: unknown): AuditValues | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "object") return raw as AuditValues;
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as AuditValues) : { valor: parsed };
  } catch {
    return { valor: raw };
  }
}

export type DiffKind = "added" | "removed" | "changed" | "same";

export interface DiffRow {
  key: string;
  before: unknown;
  after: unknown;
  kind: DiffKind;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Uma linha por campo; os alterados primeiro, os iguais por último. */
export function diffAuditValues(before: AuditValues | null, after: AuditValues | null): DiffRow[] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  const order: Record<DiffKind, number> = { changed: 0, added: 1, removed: 2, same: 3 };
  return keys
    .map((key) => {
      const hasB = !!before && key in before;
      const hasA = !!after && key in after;
      const b = before?.[key];
      const a = after?.[key];
      const kind: DiffKind = !hasB ? "added" : !hasA ? "removed" : same(a, b) ? "same" : "changed";
      return { key, before: b, after: a, kind };
    })
    .sort((x, y) => order[x.kind] - order[y.kind] || x.key.localeCompare(y.key));
}

/** "contract_id" → "Contract id"; mapeia os campos mais comuns para português. */
const FIELD_LABELS: Record<string, string> = {
  status: "Status",
  name: "Nome",
  legal_name: "Razão social",
  cnpj: "CNPJ",
  type: "Tipo",
  access_key: "Chave de acesso",
  contract_id: "Contratação",
  cte_number: "CT-e",
  invoice_number: "Número da fatura",
  due_date: "Vencimento",
  amount: "Valor",
  reason: "Motivo",
  role: "Papel",
  email: "E-mail",
};

export function fieldLabel(key: string) {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  const s = key.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const ENTITY_LABELS: Record<string, string> = {
  fiscal_document: "Documento fiscal",
  carrier: "Transportadora",
  carrier_invoice: "Fatura",
  contract: "Contratação",
  quotation: "Cotação",
  freight_table: "Tabela de frete",
  user: "Usuário",
  carrier_credential: "Integração",
};

export function entityLabel(type: string | null | undefined) {
  if (!type) return "—";
  return ENTITY_LABELS[type] ?? fieldLabel(type);
}

export function formatAuditValue(v: unknown): string {
  if (v === undefined) return "—";
  if (v === null || v === "") return "vazio";
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}
