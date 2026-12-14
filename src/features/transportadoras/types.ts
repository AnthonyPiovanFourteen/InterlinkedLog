/** Formatos de transportadora, credencial e tabela de frete trocados com a API. */

export interface CarrierItem {
  id: string;
  name: string;
  /** Razão social. Vazia nos cadastros antigos e no catálogo de integráveis. */
  legal_name: string;
  cnpj: string;
  origin_city: string;
  origin_state: string;
  status: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  /** Gateway que atende esta transportadora, ou null se não há integração. */
  gateway: string | null;
  /** Se este tenant já configurou credencial para ela. */
  integrated: boolean;
}
export interface GatewayInfo {
  name: string;
  required_secrets: string[];
  /** O que cada segredo é — vem do adaptador, não do frontend. */
  secret_hints: Record<string, string>;
  /** Documentação oficial da API, quando a transportadora publica. */
  documentation_url: string | null;
}
export interface CredentialItem {
  id: string;
  carrier_id: string;
  gateway: string;
  active: boolean;
  configured_secrets: string[];
}
/** Resposta de GET /carriers/lookup: já cadastrada, ou dados da Receita. */
export interface CnpjLookup {
  registered: {
    id: string;
    name: string;
    legal_name: string;
    cnpj: string;
    origin_city: string;
    origin_state: string;
    status: string;
  } | null;
  receita: {
    cnpj: string;
    legal_name: string;
    trade_name: string;
    city: string;
    uf: string;
    phone: string;
    email: string;
    situation: string;
  } | null;
  /** Cadastro do catálogo, ainda sem CNPJ, com o mesmo nome da Receita: completar em vez de criar. */
  incomplete?: {
    id: string;
    name: string;
  } | null;
}
export interface CarrierForm {
  name: string;
  legal_name: string;
  cnpj: string;
  origin_city: string;
  origin_state: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  status: string;
}
export const emptyForm: CarrierForm = {
  name: "",
  legal_name: "",
  cnpj: "",
  origin_city: "",
  origin_state: "",
  contact_name: "",
  contact_phone: "",
  contact_email: "",
  status: "Ativa",
};
export interface FreightTableItem {
  id: string;
  carrier_id: string;
  name: string;
  origin_city?: string;
  /** A API devolve a vigência nestes campos (não start_date/end_date). */
  validity_start: string;
  validity_end: string;
  status: string;
  routes_count?: number;
  weight_ranges_count?: number;
  fees_count?: number;
}

/** Sem acento e em minúsculas, para a busca casar "marilia" com "Marília". */
export const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
