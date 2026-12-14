# 03 — Banco de Dados

## Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    companies ||--o{ users : "company_id"
    companies ||--o{ quotations : "company_id"
    companies ||--o{ contracts : "company_id"
    companies ||--o{ audit_logs : "company_id"
    companies ||--o{ system_logs : "company_id"
    companies ||--o{ subscriptions : "company_id"

    carriers ||--o{ freight_tables : "carrier_id"
    freight_tables ||--o{ freight_table_routes : "freight_table_id"
    freight_tables ||--o{ freight_table_weight_ranges : "freight_table_id"
    freight_tables ||--o{ freight_table_fees : "freight_table_id"

    quotations ||--o{ quotation_results : "quotation_id"
    quotations ||--o{ quotation_items : "quotation_id"
    quotation_results }o--|| carriers : "carrier_id"

    contracts }o--|| quotations : "quotation_id"
    contracts }o--|| carriers : "carrier_id"
    contracts ||--o{ tracking_events : "contract_id"
    companies ||--o{ carrier_invoices : "company_id"
    carriers ||--o{ carrier_invoices : "carrier_id"
    carrier_invoices ||--o{ carrier_invoice_items : "carrier_invoice_id"
    contracts ||--o{ carrier_invoice_items : "contract_id"
    carrier_invoices ||--o{ carrier_invoice_payments : "carrier_invoice_id"
    companies ||--o{ fiscal_documents : "company_id"
    contracts ||--o{ fiscal_documents : "contract_id"
    companies ||--o{ app_notifications : "company_id"
    contracts ||--o{ app_notifications : "contract_id"
    companies ||--o| tracking_webhook_tokens : "company_id"
    companies ||--o| notification_preferences : "company_id"
    companies ||--o{ carrier_credentials : "company_id"
    carriers ||--o{ carrier_credentials : "carrier_id"
    quotations ||--o{ quotation_gateway_attempts : "quotation_id"

    users ||--o{ quotations : "user_id"
    users ||--o{ audit_logs : "user_id"
    users ||--o{ system_logs : "user_id"

    companies ||--o{ support_conversations : "company_id"
    users |o--o{ support_conversations : "user_id (nullable)"
    support_conversations ||--o{ support_messages : "conversation_id"
    support_conversations ||--o{ support_ai_turns : "conversation_id"

    companies {
        uuid id PK
        string name
        string cnpj
        string type
        string phone
        string email
        string city
        string uf
        string webhook_url
        text webhook_secret "criptografado"
    }

    users {
        uuid id PK
        uuid company_id FK
        string name
        string email UK "lower(email)"
        string password "bcrypt"
        string role "Admin | Usuário"
        string status "Ativo | Inativo"
        string token
        datetime last_access_at
    }

    carriers {
        uuid id PK
        string name
        string legal_name
        string name_key
        string cnpj "raiz única"
        string legacy_cnpj "CNPJ inválido herdado"
        string origin_city
        string origin_uf
        string contact_name
        string contact_phone
        string contact_email
        string status "Ativa | Inativa"
    }

    support_conversations {
        uuid id PK
        uuid company_id FK
        uuid user_id FK "nullable"
        string status "ia | humano | encerrada"
        boolean awaiting_reply
        datetime last_message_at
    }

    support_messages {
        uuid id PK
        uuid conversation_id FK
        uuid company_id FK
        string author "usuario | assistente | atendente"
        text body
        boolean needs_reply
    }

    support_ai_turns {
        bigint id PK
        uuid conversation_id FK
        string role
        json content
    }

    freight_tables {
        uuid id PK
        uuid carrier_id FK
        string name
        date valid_from
        date valid_until
        string status "Ativa | Inativa"
    }

    quotations {
        uuid id PK
        uuid company_id FK
        uuid user_id FK
        string nf_number
        string sender_cnpj
        string receiver_cnpj
        string origin_cep
        string destination_cep
        string origin_city
        string destination_city
        string destination_state
        decimal weight
        int boxes
        decimal volume
        decimal cargo_value
        string status "VALIDA | CONTRATADA | EXPIRADA | CANCELADA"
        date valid_until
    }

    contracts {
        uuid id PK
        uuid company_id FK
        uuid quotation_id FK
        uuid carrier_id FK
        string carrier_name
        string nf_number
        string origin_city
        string destination_city
        string destination_state
        decimal freight_value
        decimal fees
        decimal final_value
        int deadline
        string status
        string document_number
        string cte_number
        datetime cancelled_at
        string cancel_reason
    }

    carrier_credentials {
        uuid id PK
        uuid company_id FK
        uuid carrier_id FK
        string gateway
        text secrets "criptografado"
        boolean active
    }
    quotation_gateway_attempts {
        uuid id PK
        uuid quotation_id FK
        string gateway
        string status
        string message
    }
    tracking_events {
        uuid id PK
        uuid contract_id FK
        string title
        date date
        string time
        string observation
        string origin
        string external_id
    }
```

---

## Tabela: `companies`

Empresa raiz de cada tenant.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `name` | VARCHAR | N | Razão social |
| `cnpj` | VARCHAR(18) | N | CNPJ formatado |
| `type` | VARCHAR(50) | N | Tipo da empresa |
| `phone` | VARCHAR(20) | S | Telefone |
| `email` | VARCHAR | S | E-mail de contato |
| `notification_email` | VARCHAR(255) | S | E-mails que recebem os alertas, separados por vírgula. Vazio desliga; o sino continua |
| `quotation_validity_days` | SMALLINT | N | Validade padrão das novas cotações (1 a 90; default 7) |
| `city` | VARCHAR | S | Cidade |
| `uf` | VARCHAR(2) | S | Estado |
| `webhook_url` | VARCHAR(500) | S | URL do sistema da empresa (integração sistêmica). Só endereço público (HTTPS em produção), conferido ao salvar e no envio |
| `webhook_secret` | TEXT | S | Segredo `whsec_...` do HMAC. **Criptografado** pelo cast do model (`APP_KEY`) e fora da serialização (`$hidden`) |
| `created_at` / `updated_at` | DATETIME | S | Timestamps Laravel |

**Integração sistêmica:** com `webhook_url` preenchida, a empresa recebe no
sistema dela (ERP/CRM) os eventos do frete — `contrato.criado` e
`rastreio.atualizado`, assinados com o `webhook_secret`. É o caso das empresas
médias, com sistema próprio; as demais usam só o chat da plataforma. Sem URL, o
segredo é apagado.

---

## Tabela: `users`

Usuários do sistema, sempre escopados por `company_id`.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` (cascade delete) |
| `name` | VARCHAR | N | Nome completo |
| `email` | VARCHAR | N | E-mail único |
| `password` | VARCHAR | N | Hash bcrypt |
| `role` | VARCHAR(30) | N | `Admin` ou `Usuário` |
| `status` | VARCHAR(20) | N | `Ativo` ou `Inativo` |
| `last_access_at` | TIMESTAMP | S | Último acesso |

> O token de sessão não fica em `users`: vive no cache (`user_token:{token}` →
> id do usuário, validade de 1 dia), e é revogado ao inativar ou excluir o
> usuário.

**Índices:** PK `id`, UK `email`, UK `users_email_lower_unique` em `lower(email)`
(e-mail único sem diferenciar caixa, como fazia a collation do MySQL)

**Permissões e sessão:** só `Admin` cria, exclui e muda `role` ou `status`;
usuário comum altera só o próprio `name`; admin não muda o próprio
`role` nem `status`. Usuário que passa a `Inativo` ou é excluído tem o token
revogado na hora, e a validação do token confere `status = 'Ativo'`.

---

## Tabela: `carriers`

**Cadastro único de transportadoras**, global: uma linha por empresa
transportadora, compartilhada por todos os tenants (a coluna `company_id` saiu
em `2026_08_24_000002`). O que é privado por tenant é a tabela de frete e a
credencial de API.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `name` | VARCHAR | N | Nome (fantasia) da transportadora |
| `legal_name` | VARCHAR | S | Razão social |
| `name_key` | VARCHAR | N | Nome normalizado: sem acento, caixa, pontuação e sufixo societário (`Carrier::nameKey()`) |
| `cnpj` | VARCHAR(18) | N | CNPJ válido com máscara canônica, ou vazio (catálogo de integráveis, ou CNPJ herdado inválido) |
| `legacy_cnpj` | VARCHAR(30) | S | CNPJ **inválido** herdado do sistema antigo, que aceitava qualquer texto ("N/A", zeros, dígito errado). Só registro: não é identidade, não agrupa duplicatas e não aparece na API |
| `origin_city` | VARCHAR | N | Cidade de origem operacional |
| `origin_uf` | VARCHAR(2) | N | Estado de origem |
| `contact_name` | VARCHAR | S | Nome do contato |
| `contact_phone` | VARCHAR | S | Telefone do contato |
| `contact_email` | VARCHAR | S | E-mail do contato |
| `status` | VARCHAR(20) | N | `Ativa` ou `Inativa` |

**Índices:** `name_key`; `carriers_cnpj_root_unique` — único em
`substr(cnpj, 1, 10)` onde `cnpj <> ''`; `carriers_name_key_without_cnpj_unique`
— único em `name_key` onde `cnpj = ''`.

**Regras de identidade:**

- A identidade é a **raiz do CNPJ** (8 primeiros caracteres). Com a máscara
  canônica (`XX.XXX.XXX/XXXX-DV`), a raiz são os 10 primeiros caracteres da
  coluna. Matriz e filiais são a mesma transportadora.
- Sem CNPJ, vale o `name_key`. Homônimos com raízes de CNPJ diferentes são
  empresas diferentes e são permitidos.
- O CNPJ é validado com dígito verificador (`Domain/Entities/Cnpj.php`) e aceita
  o formato **alfanumérico** da Receita (IN RFB 2.229/2024, emitido desde julho
  de 2026): 12 posições `0-9`/`A-Z` e dois dígitos verificadores numéricos,
  pelo mesmo módulo 11 com cada caractere valendo o código ASCII menos 48.
- CNPJ inválido herdado não é identidade: vai para `legacy_cnpj` e o cadastro
  fica com `cnpj = ''`. Duas transportadoras com o mesmo CNPJ fictício **não**
  são fundidas por causa dele.
- Cadastro sem CNPJ pode ser completado. O CNPJ preenchido pode ser corrigido
  enquanto nenhuma outra empresa usa a transportadora. CNPJ novo, nos dois
  casos, é conferido na Receita (BrasilAPI): o nome do cadastro precisa bater
  com o nome fantasia ou a razão social. Sem resposta da Receita não há como
  conferir, e a alteração passa.
- Completar o CNPJ é uma escrita condicional (`UPDATE carriers SET cnpj = ?
  WHERE id = ? AND cnpj = ''`): de duas empresas completando ao mesmo tempo, só
  uma grava.
- **Cadastro compartilhado:** enquanto outra empresa usa a transportadora
  (tabela de frete, contrato, cotação ou credencial — contados por query
  builder, sem escopo de tenant), uma empresa só completa campos vazios.
  Renomear, inativar ou trocar valor preenchido é recusado (`409`); reativar é
  sempre permitido.
- Transportadora em uso por **qualquer** empresa não é excluída. A garantia é
  do banco: as FKs de `freight_tables`, `quotation_results`, `contracts` e
  `carrier_credentials` para `carriers` são **`RESTRICT`** (até a migration
  `create_carrier_registry` eram `CASCADE`, e excluir a transportadora apagava
  dados de todas as empresas). Para deixar de usá-la, a empresa inativa as
  próprias tabelas de frete e integrações.

**Unificação de duplicatas** (`CarrierRegistryConsolidator`, rodado pela
migration `create_carrier_registry` e pelo `db:import-mysql`): primeiro
normaliza — `name_key`, máscara do CNPJ válido, e CNPJ inválido movido para
`legacy_cnpj`. Depois agrupa por raiz de CNPJ **válido** e, sem CNPJ, por
`name_key` (um cadastro sem CNPJ se junta a um com CNPJ de mesmo nome quando só
existe uma raiz com esse nome). Mantém o cadastro com CNPJ, depois o mais
antigo; preenche os campos vazios dele com os das duplicatas (e fica `Ativa` se
alguma duplicata estava); reponta `freight_tables`, `quotation_results`,
`contracts` e `carrier_credentials` e apaga as duplicatas. Credencial repetida
da mesma empresa: fica uma só — a ativa antes da inativa, depois a do cadastro
mantido, depois a mais recente. Se a mesma empresa tiver tabelas de frete com a
mesma vigência nos dois cadastros, **aborta** pedindo ajuste manual.

O `CarrierCatalogSeeder` (catálogo das integráveis, roda em todo boot) não
recria um item quando já existe cadastro cujo `name_key` o contém —
"Braspress Transportes Urgentes", completado com o nome da Receita, conta como
"Braspress".

---

## Tabela: `freight_tables`

Tabelas de frete por transportadora.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `carrier_id` | UUID | N | FK → `carriers.id` (**restrict** on delete — era cascade) |
| `company_id` | UUID | N | FK → `companies.id`; `TenantScoped` |
| `name` | VARCHAR | N | Nome identificador da tabela |
| `valid_from` | DATE | N | Início da vigência |
| `valid_until` | DATE | N | Fim da vigência |
| `status` | VARCHAR(20) | N | `Ativa` ou `Inativa` |

**Único:** `(carrier_id, company_id, valid_from)`.

**Escolha da tabela na cotação:** com mais de uma tabela `Ativa` da mesma
transportadora cobrindo a rota, vale a vigente hoje e, entre as vigentes, a de
`valid_from` mais recente — escolha determinística. **Pendência conhecida:** a
vigência ordena, mas não filtra; se a única tabela ativa que cobre a rota
estiver vencida, ela ainda é usada.

---

## Tabela: `freight_table_routes`

Rotas cobertas por uma tabela de frete.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `freight_table_id` | UUID | FK → `freight_tables.id` |
| `origin_city` | VARCHAR | Cidade de origem |
| `origin_uf` | VARCHAR(2) | Estado de origem |
| `destination_city` | VARCHAR | Cidade de destino |
| `destination_uf` | VARCHAR(2) | Estado de destino |

**Índice:** `freight_table_routes_destination_key_index` em
`(destination_uf, lower(immutable_unaccent(destination_city)))` — a busca da
rota pelo motor de cotação ignora acento e caixa (ver "Comparação de texto").

---

## Tabela: `freight_table_weight_ranges`

Faixas de peso e valores da tabela de frete.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `freight_table_id` | UUID | FK → `freight_tables.id` |
| `weight_start` | DECIMAL | Início da faixa (kg) |
| `weight_end` | DECIMAL | Fim da faixa (kg) |
| `price` | DECIMAL | Valor do frete para a faixa |
| `deadline` | INT | Prazo em dias |

---

## Tabela: `freight_table_fees`

Taxas adicionais da tabela de frete.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `freight_table_id` | UUID | FK → `freight_tables.id` |
| `fee_type` | VARCHAR(50) | Tipo: `ad_valorem`, `gris`, `despacho`, `pedagio`, `tde`, `frete_minimo`, `cubagem` |
| `value` | DECIMAL(10,2) | Valor da taxa |
| `is_percentage` | BOOLEAN | `true` = % do valor NF; `false` = valor fixo |

---

## Tabela: `quotations`

Cotações de frete geradas pelo sistema.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` |
| `user_id` | UUID | N | FK → `users.id` |
| `quote_number` | VARCHAR(30) | S | Número legível `COT-AAAAMMDD-XXXXXX`; único por empresa |
| `nf_number` | VARCHAR(20) | N | Número da Nota Fiscal |
| `sender_cnpj` | VARCHAR(18) | N | CNPJ do remetente |
| `receiver_cnpj` | VARCHAR(18) | N | CNPJ do destinatário |
| `origin_cep` | VARCHAR(10) | N | CEP de origem |
| `destination_cep` | VARCHAR(10) | N | CEP de destino |
| `origin_city` | VARCHAR | N | Cidade de origem (resolvida do CEP) |
| `destination_city` | VARCHAR | N | Cidade de destino (resolvida do CEP) |
| `destination_state` | VARCHAR(2) | N | Estado de destino |
| `collection_date` | DATE | S | Data prevista de coleta |
| `modal` | VARCHAR(10) | S | `rod`, `aer`, `flu`, `fer` |
| `operation_type` | VARCHAR(20) | S | `remessa`, `recebimento`, `transferencia`, `cotacao`, `ecommerce`, `outros` |
| `freight_condition` | VARCHAR(3) | S | `CIF` ou `FOB` |
| `origin_street` / `origin_number` / `origin_complement` / `origin_district` | VARCHAR | S | Endereço de coleta |
| `destination_street` / `destination_number` / `destination_complement` / `destination_district` | VARCHAR | S | Endereço de entrega |
| `weight` | DECIMAL(8,2) | N | Peso real em kg |
| `boxes` | INT | N | Número de volumes |
| `volume` | DECIMAL(8,3) | N | Volume em m³ |
| `cargo_value` | DECIMAL(10,2) | N | Valor da mercadoria |
| `cubage_factor` | DECIMAL(8,2) | N | Fator kg/m³ (default 300) |
| `cubage_weight` | DECIMAL(10,2) | S | Volume × fator |
| `billable_weight` | DECIMAL(10,2) | S | Maior entre peso real e cubado; usado pelo motor |
| `status` | VARCHAR(20) | N | `VALIDA`, `CONTRATADA`, `EXPIRADA`, `CANCELADA` |
| `valid_until` | DATE | N | Validade de 7 dias a partir da criação |

**Único:** `(company_id, quote_number)` — cotações antigas podem ter
`quote_number` nulo. **Cubagem:** quando há itens com dimensões, o motor usa
`billable_weight`; cotações sem itens usam o peso informado.

**Limites:** os das colunas — `weight` até 999.999,99, `volume` até 99.999,999,
`cargo_value` até 99.999.999,99 e `boxes` até 100.000 (constantes em
`Domain\Entities\Quotation`). A API e o chat validam antes do `INSERT`, que o
PostgreSQL recusaria (antes, erro 500).

**Ciclo de vida do status:**
```
VALIDA (7 dias) → CONTRATADA / EXPIRADA / CANCELADA
```

---

## Tabela: `quotation_items`

Itens detalhados da carga (opcionais; substituem os totais informados).

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `quotation_id` | UUID | N | FK → `quotations.id` (cascade) |
| `description` | VARCHAR | N | Descrição do item |
| `product_code` | VARCHAR | S | Código do produto |
| `product_class` | VARCHAR | S | Classe do produto |
| `quantity` | DECIMAL(10,3) | N | Quantidade |
| `unit_value` | DECIMAL(12,2) | N | Valor unitário |
| `weight` | DECIMAL(10,3) | N | Peso unitário em kg |
| `volume` | DECIMAL(10,4) | N | Volume unitário em m³ |
| `width` / `height` / `depth` | DECIMAL(8,3) | S | Dimensões em metros |
| `cubage_weight` | DECIMAL(10,3) | N | Volume × quantidade × fator |
| `notes` | TEXT | S | Observação |

O volume unitário é calculado por `largura × altura × profundidade` quando as
três dimensões são informadas; caso contrário, usa o `volume` enviado.

---

## Tabela: `quotation_results`

Resultados do motor de cotação para cada transportadora.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `quotation_id` | UUID | FK → `quotations.id` |
| `carrier_id` | UUID | FK → `carriers.id` (**restrict** on delete) |
| `carrier_name` | VARCHAR | Nome da transportadora (desnormalizado) |
| `freight_value` | DECIMAL(10,2) | Frete base |
| `fees` | DECIMAL(10,2) | Total de taxas |
| `final_value` | DECIMAL(10,2) | Total (frete + taxas, mínimo aplicado) |
| `deadline` | INT | Prazo em dias |
| `fees_breakdown` | JSON | Detalhamento por taxa |
| `source` | VARCHAR(20) | `tabela` ou `api` — de onde veio o preço |
| `gateway` | VARCHAR(50) | Adaptador que cotou, quando `source = api` |
| `service` | VARCHAR | Serviço escolhido, quando a transportadora oferece mais de um |
| `protocol` | VARCHAR | Protocolo da cotação na transportadora |

> Sem `source` e `gateway` não há como auditar de onde saiu o preço de um
> contrato três meses depois.

---

## Tabela: `quotation_gateway_attempts`

Estado da consulta a cada transportadora integrada, dentro de uma cotação.
É o que permite à tela mostrar quem ainda está por vir e o que falhou.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `quotation_id` | UUID | FK → `quotations.id` |
| `gateway` | VARCHAR(50) | Nome do adaptador |
| `status` | VARCHAR(20) | `pendente`, `cotada`, `nao_atende`, `indisponivel`, `erro` |
| `message` | VARCHAR | Mensagem ao usuário quando falha; nula no caminho feliz |

**Único:** `(quotation_id, gateway)`

`nao_atende` **não é erro** — é resposta legítima de negócio: a transportadora
não faz aquele trecho.

---

## Tabela: `carrier_credentials`

Credenciais de API das transportadoras, **por tenant** — mesma decisão de
`freight_tables`: a transportadora é catálogo global, mas o contrato (e portanto
a credencial e o preço) é de cada empresa.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `company_id` | UUID | FK → `companies.id` · **NOT NULL** · `TenantScoped` |
| `carrier_id` | UUID | FK → `carriers.id` (**restrict** on delete) |
| `gateway` | VARCHAR(50) | Adaptador: `braspress`, `jadlog`, `jamef`, `loggi`, `rodonaves` |
| `secrets` | TEXT | **Criptografado** (`encrypted:array`). Nunca retorna em resposta |
| `active` | BOOLEAN | Integração ligada |

**Único:** `(company_id, carrier_id)` · **Índice:** `(company_id, active)`

---

## Tabela: `contracts`

Contratos gerados a partir de cotações aprovadas.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` |
| `quotation_id` | UUID | N | FK → `quotations.id` |
| `carrier_id` | UUID | N | FK → `carriers.id` (**restrict** on delete) |
| `carrier_name` | VARCHAR | N | Nome (desnormalizado para histórico) |
| `nf_number` | VARCHAR(20) | N | Número da NF |
| `origin_city` | VARCHAR | N | Cidade de origem |
| `destination_city` | VARCHAR | N | Cidade de destino |
| `destination_state` | VARCHAR(2) | N | Estado de destino |
| `freight_value` | DECIMAL(10,2) | N | Frete base contratado |
| `fees` | DECIMAL(10,2) | N | Taxas contratadas |
| `final_value` | DECIMAL(10,2) | N | Valor total do contrato |
| `deadline` | INT | N | Prazo contratado em dias |
| `status` | VARCHAR(30) | N | `Aguardando Transportadora`, `Em Andamento`, `Entregue`, `Cancelado` |
| `document_number` | VARCHAR | N | Número do documento de coleta |
| `cte_number` | VARCHAR | S | CT-e (registrado após emissão pela transportadora) |
| `cancelled_at` | TIMESTAMP | S | Data/hora do cancelamento |
| `cancel_reason` | VARCHAR | S | Motivo do cancelamento |

---

## Tabela: `tracking_events`

> `contracts` ganhou `tracking_mode` (`automatico` | `manual`) e
> `tracking_gateway`, definidos na contratação e imutáveis. Automático quando há
> API com credencial ativa; manual caso contrário. Os dois não se misturam.
>
> Também ganhou `pod_path`, `pod_name` e `pod_uploaded_at` para o comprovante de
> entrega (PDF/JPG/PNG no volume privado). Ao anexar o POD, o contrato vira
> `Entregue` e um evento `Entregue` é criado se ainda não existir.


Eventos de rastreamento vinculados a contratos.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `contract_id` | UUID | N | FK → `contracts.id` (cascade delete) |
| `title` | VARCHAR | N | Status livre (qualquer texto) |
| `date` | DATE | N | Data do evento |
| `time` | VARCHAR | N | Hora do evento (HH:MM) |
| `observation` | VARCHAR | S | Observação — único input manual em contrato automático |
| `origin` | VARCHAR(20) | N | `manual` ou `api` |
| `external_id` | VARCHAR | S | Identificador do evento na transportadora |

**Único:** `(contract_id, external_id)` — é o que permite ao sincronismo e ao
webhook rodar quantas vezes for sem duplicar evento. O reenvio atualiza os
dados do evento e **preserva o `id`**.

> **Taxas legadas:** `frete_minimo` e `cubagem` em `freight_table_fees` são
> ignoradas pelo motor. O frete mínimo é negociado com a transportadora e a
> cubagem já entra pelo peso faturável (`max(peso real, cubado)`).

---

## Tabela: `carrier_invoices`

Fatura da transportadora (conta a pagar), vinculada a uma ou mais contratações.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` (cascade) |
| `carrier_id` | UUID | N | FK → `carriers.id` |
| `carrier_name` | VARCHAR | N | Nome desnormalizado para histórico |
| `invoice_number` | VARCHAR(60) | N | Número da fatura |
| `series` | VARCHAR(20) | N | Série (default `''`) |
| `issued_at` | DATE | N | Emissão |
| `due_date` | DATE | N | Vencimento atual |
| `original_due_date` | DATE | N | Vencimento original |
| `charged_total` | DECIMAL(12,2) | N | Soma dos valores cobrados |
| `calculated_total` | DECIMAL(12,2) | N | Soma dos valores contratados |
| `approved_total` | DECIMAL(12,2) | N | Soma dos valores aprovados |
| `paid_total` | DECIMAL(12,2) | N | Soma dos pagamentos |
| `status` | VARCHAR(30) | N | `RECEBIDA`, `EM_CONFERENCIA`, `APROVADA`, `CONTESTADA`, `PAGA`, `CANCELADA` |
| `payment_method` | VARCHAR(30) | S | `PIX`, `BOLETO`, `TRANSFERENCIA`, `DINHEIRO`, `OUTRO` |
| `notes` | TEXT | S | Observações |
| `status_reason` | TEXT | S | Motivo da contestação/cancelamento |
| `attachment_path` | VARCHAR | S | Caminho no disco privado |
| `attachment_name` | VARCHAR | S | Nome original do anexo |
| `approved_at` / `approved_by` | TIMESTAMP / UUID | S | Aprovação (usuário) |
| `paid_at` | TIMESTAMP | S | Quando ficou totalmente paga |
| `cancelled_at` | TIMESTAMP | S | Cancelamento |

**Único:** `(company_id, carrier_id, invoice_number, series)` — evita lançar a
mesma fatura duas vezes. **Índices:** `(company_id, status)`,
`(company_id, due_date)`.

---

## Tabela: `carrier_invoice_items`

Itens da fatura, um por contrato coberto.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `carrier_invoice_id` | UUID | N | FK → `carrier_invoices.id` (cascade) |
| `contract_id` | UUID | N | FK → `contracts.id` |
| `nf_number` | VARCHAR(20) | N | NF do contrato (snapshot) |
| `cte_number` | VARCHAR | S | CT-e (snapshot/editável) |
| `calculated_value` | DECIMAL(12,2) | N | Valor contratado (`contract.final_value` no momento) |
| `charged_value` | DECIMAL(12,2) | N | Valor cobrado pela transportadora |
| `approved_value` | DECIMAL(12,2) | N | Valor aprovado na conferência |
| `notes` | TEXT | S | Observação do item |

**Único:** `(carrier_invoice_id, contract_id)`.

---

## Tabela: `carrier_invoice_payments`

Pagamentos (totais ou parciais) de uma fatura.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `carrier_invoice_id` | UUID | N | FK → `carrier_invoices.id` (cascade) |
| `paid_at` | DATE | N | Data do pagamento |
| `amount` | DECIMAL(12,2) | N | Valor pago |
| `method` | VARCHAR(30) | N | Forma de pagamento |
| `reference` | VARCHAR(100) | S | Referência/comprovante |
| `notes` | TEXT | S | Observação |
| `created_by` | UUID | S | FK → `users.id` (null on delete) |

**Índice:** `(carrier_invoice_id, paid_at)`.

---

## Tabela: `fiscal_documents`

XML de NF-e/CT-e recebido, armazenado e vinculado (opcionalmente) a um contrato.
Não há emissão fiscal.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` (cascade) |
| `contract_id` | UUID | S | FK → `contracts.id` (null on delete) |
| `type` | VARCHAR(3) | N | `NFE` ou `CTE` |
| `access_key` | VARCHAR(44) | N | Chave de acesso |
| `series` | VARCHAR(10) | S | Série |
| `number` | VARCHAR(20) | S | Número |
| `issued_at` | DATETIME | S | Emissão |
| `status` | VARCHAR(20) | N | `AUTORIZADA`, `CANCELADA`, `INUTILIZADA`, `DESCONHECIDA` |
| `issuer_cnpj` / `issuer_name` | VARCHAR | S | Emitente |
| `recipient_cnpj` / `recipient_name` | VARCHAR | S | Destinatário |
| `total_value` | DECIMAL(12,2) | S | Valor total |
| `weight` | DECIMAL(10,3) | S | Peso (kg) |
| `volume` | DECIMAL(10,4) | S | Volume (m³), quando houver |
| `item_count` | INT | S | Itens da NF-e ou NF-e vinculadas ao CT-e |
| `nfe_keys` | JSON | S | Chaves das NF-e cobertas pelo CT-e |
| `xml_path` / `xml_name` | VARCHAR | S | Arquivo no volume privado e nome original |
| `notes` | TEXT | S | Observações |
| `uploaded_by` | UUID | S | FK → `users.id` (null on delete) |

**Único:** `(company_id, type, access_key)` — impede importar o mesmo documento
duas vezes. **Índices:** `(company_id, type)`, `(company_id, issued_at)`,
`(company_id, contract_id)`.

---

## Tabela: `app_notifications`

Notificações in-app por empresa (entrega, ocorrência, comprovante e atraso).
São globais para a empresa; o `read_at` marca a leitura.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` (cascade) |
| `contract_id` | UUID | S | FK → `contracts.id` (null on delete) |
| `type` | VARCHAR(30) | N | `RASTREIO`, `ENTREGA`, `ATRASO`, `POD` |
| `title` | VARCHAR | N | Título |
| `body` | TEXT | S | Detalhe |
| `read_at` | TIMESTAMP | S | Leitura |

**Índices:** `(company_id, read_at)`, `(company_id, created_at)`.

O comando `tracking:alerts` cria no máximo uma notificação `ATRASO` por contrato
a cada 24h; a data prevista é `created_at + deadline`.

---

## Tabela: `tracking_webhook_tokens`

Token do webhook de entrada de rastreio, um por empresa.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` (cascade); único |
| `token_hash` | VARCHAR(64) | N | SHA-256 do token; o token puro nunca é gravado |
| `last_used_at` | TIMESTAMP | S | Último uso |
| `created_at` / `updated_at` | TIMESTAMP | N | Auditoria |

O token puro só aparece na resposta da geração/regeneração. Gerar outro
invalida o anterior. O endpoint público é
`POST /api/v1/tracking/webhook` com `X-Webhook-Token`.

---

## Tabela: `notification_preferences`

Canais ligados por empresa e tipo. Sem linha, todos os canais ficam ligados
(comportamento padrão).

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `company_id` | UUID | N | PK e FK → `companies.id` (cascade) |
| `tracking_in_app` / `tracking_email` | BOOLEAN | N | Tipo `RASTREIO` (default `true`) |
| `delivery_in_app` / `delivery_email` | BOOLEAN | N | Tipo `ENTREGA` (default `true`) |
| `delay_in_app` / `delay_email` | BOOLEAN | N | Tipo `ATRASO` (default `true`) |
| `pod_in_app` / `pod_email` | BOOLEAN | N | Tipo `POD` (default `true`) |
| `created_at` / `updated_at` | TIMESTAMP | N | Auditoria |

O sino e o e-mail são independentes: desligar um não desliga o outro. O e-mail
também depende de `companies.notification_email` estar preenchido.

---

## Tabela: `audit_logs`

Trilha de auditoria de ações dos usuários.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` |
| `user_id` | UUID | N | FK → `users.id` |
| `user_name` | VARCHAR | N | Nome do usuário (desnormalizado) |
| `module` | VARCHAR | N | Módulo afetado (ex: `quotations`) |
| `action` | VARCHAR | N | Ação executada (ex: `create`, `cancel`) |
| `entity_type` | VARCHAR | N | Tipo da entidade |
| `entity_id` | UUID | S | ID da entidade afetada |
| `old_values` | TEXT | S | JSON com valores anteriores |
| `new_values` | TEXT | S | JSON com novos valores |
| `created_at` | TIMESTAMP | S | Data/hora do evento |

---

## Tabela: `system_logs`

Logs técnicos do sistema.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `company_id` | UUID | FK → `companies.id` |
| `user_id` | UUID | FK → `users.id` |
| `user_name` | VARCHAR | Nome do usuário |
| `level` | VARCHAR | `info`, `warning`, `error` |
| `event` | VARCHAR | Tipo do evento |
| `message` | TEXT | Mensagem descritiva |

---

## Tabela: `subscriptions`

Assinaturas de plano por empresa (estrutura preparada para SaaS).

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | Chave primária |
| `company_id` | UUID | FK → `companies.id` |
| `plan_name` | VARCHAR | Nome do plano |
| `price` | DECIMAL(10,2) | Preço mensal |
| `status` | VARCHAR(20) | `Ativa` ou `Inativa` |
| `due_date` | DATE | Data de vencimento |

---

## Tabela: `support_conversations`

Conversas do chat com IA dentro da plataforma — uma por usuário de cada vez.
`TenantScoped`.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `company_id` | UUID | N | FK → `companies.id` (cascade delete) |
| `user_id` | UUID | S | FK → `users.id` (null on delete) — quem abriu o chat. Usuário excluído: a conversa fica no histórico, sem autor |
| `status` | VARCHAR(20) | N | `ia` (padrão), `humano` ou `encerrada` |
| `awaiting_reply` | BOOLEAN | N | Há mensagem esperando a resposta da IA (a tela mostra "digitando…" e consulta de novo). Derivado: `status = 'ia'` e alguma mensagem com `needs_reply` |
| `last_message_at` | DATETIME | S | Última mensagem |
| `created_at` / `updated_at` | DATETIME | S | Timestamps |

**Índices:** `(company_id, status)`, `(company_id, user_id, status)`

**Ciclo de vida:** `ia` ⇄ `humano` → `encerrada`. Em `humano` a IA não
responde: a conversa foi passada ao administrador da empresa — pela IA, pelas
regras ou porque ele assumiu —, e a resposta dele também a leva para `humano`.
`encerrada` não volta — **Nova conversa** encerra a atual, e a próxima mensagem
abre outra. A conversa com a IA parada há mais de 24h é encerrada quando chega
a próxima mensagem, que abre outra (mantém limitada a transcrição reenviada ao
modelo); conversa esperando o administrador não expira.

**Uma conversa aberta por usuário:** uma trava por usuário (`Cache::lock`)
impede que duas mensagens simultâneas (duas abas) abram duas. Status e
`awaiting_reply` são gravados de forma pontual, sem regravar a linha a partir
de uma leitura antiga — o job da resposta e o administrador escrevem na mesma
linha. O status muda com `changeStatus`, condicional ao status de origem no
próprio `UPDATE` (responder ou mudar para `ia`/`humano` só a partir de `ia` ou
`humano`; encerrar, sempre). O `awaiting_reply` é recalculado pelo
`refreshAwaiting` num único `UPDATE` a partir das mensagens: calcular antes e
gravar depois deixaria uma resposta que termina junto com uma mensagem nova
apagar o "digitando…" dela.

**Visibilidade na API:** admin vê todas as da empresa; usuário comum, só as
próprias.

---

## Tabela: `support_messages`

Mensagens visíveis da conversa — o que aparece no chat. `TenantScoped`.

| Coluna | Tipo | Null | Descrição |
|--------|------|------|-----------|
| `id` | UUID | N | Chave primária |
| `conversation_id` | UUID | N | FK → `support_conversations.id` (cascade delete) |
| `company_id` | UUID | N | FK → `companies.id` (cascade delete) |
| `author` | VARCHAR(20) | N | `usuario`, `assistente` (IA ou regras) ou `atendente` (administrador da empresa) |
| `body` | TEXT | N | Texto |
| `needs_reply` | BOOLEAN | N | Mensagem do usuário que foi para a IA e ainda não teve a resposta tratada (padrão `false`) |
| `created_at` | DATETIME | S | Data/hora |

**Índice:** `(conversation_id, created_at)`

**Espera da resposta:** mensagem do usuário enviada com a conversa em `ia` entra
com `needs_reply = true`. O job da resposta fecha a espera com o
`completeReply`, numa transação: trava a linha da mensagem do usuário
(`lockForUpdate`), grava a resposta e a troca com o modelo e marca
`needs_reply = false`. Se a mensagem já estava tratada, não grava nada — um job
repetido (worker morto depois de responder) não responde duas vezes.

---

## Tabela: `support_ai_turns`

Transcrição da conversa com o modelo **como foi enviada** no formato da OpenAI:
mensagens do usuário, do assistente (com as chamadas de ferramenta e os campos
próprios do provedor, como a assinatura do raciocínio do Gemini ou os
`reasoning_details` do OpenRouter) e as respostas das ferramentas.
**Append-only** — a mensagem do assistente volta ao provedor sem alteração. A
transcrição inteira fica guardada; a cada chamada vão ao modelo só as últimas
40 entradas, em no máximo ~24.000 caracteres, sempre a partir de uma mensagem
do usuário. Uma troca é gravada inteira numa transação, e toda chamada de
ferramenta tem a resposta dela logo depois — senão o provedor recusaria o
histórico.

Quem grava a troca é o job da resposta, junto com a mensagem do assistente
(`completeReply`) e só se a resposta for entregue: resposta descartada não
entra, só a mensagem do usuário. As mensagens trocadas com o administrador
também entram, para a IA ter o contexto se a conversa voltar para ela: a do
usuário enviada em `humano` como `user`, com o prefixo "(mensagem enviada ao
administrador)", e a resposta do administrador como `assistant`, com o prefixo
"(resposta do administrador da empresa)".

Sem `company_id` e sem escopo de tenant: só é lida a partir da conversa, que já
é do tenant.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | BIGINT | Chave primária (autoincremento — define a ordem) |
| `conversation_id` | UUID | FK → `support_conversations.id` (cascade delete) |
| `role` | VARCHAR(10) | `user`, `assistant` ou `tool` |
| `content` | JSON | A mensagem inteira, como foi trocada com o provedor |
| `created_at` | DATETIME | Data/hora |

---

## Comparação de texto e tipos (PostgreSQL)

No MySQL a collation `utf8mb4_unicode_ci` fazia o `LIKE` ignorar acento e caixa
e o índice único de e-mail ignorar caixa. O PostgreSQL compara byte a byte, então
essas garantias passaram a ser explícitas (migration `postgres_text_matching`):

| Objeto | Para quê |
|---|---|
| Extensão `unaccent` | Remove acentos |
| Função `immutable_unaccent(text)` | Versão `IMMUTABLE` da `unaccent()` (que é `STABLE`) — pode entrar em índice funcional |
| `freight_table_routes_destination_key_index` | Busca da rota por `(destination_uf, lower(immutable_unaccent(destination_city)))` |
| `users_email_lower_unique` | E-mail único sem diferenciar caixa |

Nos repositórios, a comparação usa `App\Infrastructure\Persistence\TextMatch`:
`equals` (igualdade sem acento nem caixa: rota, origem da transportadora) e
`contains` (busca por trecho com `ilike`: listagem de cotações). Em outro driver
(o smoke test em SQLite) cai no `LIKE`, e a migration não faz nada.

> O motor de cotação ainda valida a rota em PHP, diferenciando acento — a
> camada SQL encontra a rota, mas a cotação não casa "Marilia" com "Marília".
> Pendência ao mantenedor, não alterada pela troca de banco.

**Tipos:** as chaves são `uuid` nativo (texto malformado comparado com `uuid` é
erro `22P02`, que aborta a transação — por isso a validação na rota e no corpo,
ver APISpecification) e `boolean` é boolean de verdade (o MySQL guardava
`tinyint`).

---

## Migrations

14 migrations criadas em `2026-06-16`, executadas em ordem sequencial:

| # | Migration | O que cria |
|---|-----------|-----------|
| 001 | `create_companies_table` | Tabela `companies` |
| 002 | `create_users_table` | Tabela `users` (FK companies) |
| 003 | `create_carriers_table` | Tabela `carriers` (FK companies) |
| 004 | `create_freight_tables_table` | Tabela `freight_tables` (FK carriers) |
| 005 | `create_freight_table_routes_table` | Tabela `freight_table_routes` |
| 006 | `create_freight_table_weight_ranges_table` | Tabela `freight_table_weight_ranges` |
| 007 | `create_freight_table_fees_table` | Tabela `freight_table_fees` |
| 008 | `create_subscriptions_table` | Tabela `subscriptions` |
| 009 | `create_quotations_table` | Tabela `quotations` (FK companies, users) |
| 010 | `create_quotation_results_table` | Tabela `quotation_results` (FK quotations, carriers) |
| 011 | `create_contracts_table` | Tabela `contracts` (FK companies, quotations, carriers) |
| 012 | `create_tracking_events_table` | Tabela `tracking_events` (FK contracts) |
| 013 | `create_audit_logs_table` | Tabela `audit_logs` (FK companies, users) |
| 014 | `create_system_logs_table` | Tabela `system_logs` (FK companies, users) |

Migrations de `2026-12-01` (PostgreSQL, cadastro único, atendimento):

| Migration | O que faz |
|-----------|-----------|
| `postgres_text_matching` | Extensão `unaccent`, função `immutable_unaccent`, índice da rota por cidade normalizada, e-mail único em `lower(email)`. Só em PostgreSQL. Se a extensão já existe em outro schema (o Supabase usa `extensions`), a função aponta para ele |
| `create_carrier_registry` | `carriers.legal_name`, `carriers.name_key` e `carriers.legacy_cnpj`; FKs de `freight_tables`, `quotation_results`, `contracts` e `carrier_credentials` para `carriers` passam de `CASCADE` a `RESTRICT`; move CNPJ inválido para `legacy_cnpj` e unifica as duplicatas existentes; índices únicos de raiz de CNPJ e de nome sem CNPJ |
| `create_customer_support` | `companies.webhook_url` e `companies.webhook_secret`; tabelas `support_conversations`, `support_messages` e `support_ai_turns` |

Migrations de `2026-12-13` (faturas, cotação completa, documentos fiscais, POD/notificações e webhook de entrada):

| Migration | O que faz |
|-----------|-----------|
| `2026_12_13_000001_create_carrier_invoices` | `carrier_invoices`, `carrier_invoice_items` e `carrier_invoice_payments` (contas a pagar) |
| `2026_12_13_000002_expand_quotations_for_full_quote` | Itens da cotação (`quotation_items`), endereços e campos da cotação completa |
| `2026_12_13_000003_create_fiscal_documents` | `fiscal_documents` (XML de NF-e/CT-e recebido e vínculo ao contrato) |
| `2026_12_13_000004_add_pod_and_notifications` | `contracts.pod_path`/`pod_name`/`pod_uploaded_at` e `app_notifications` |
| `2026_12_13_000005_create_tracking_webhook_tokens` | `tracking_webhook_tokens` (token de entrada de rastreio por empresa) |
| `2026_12_13_000006_add_notification_email_to_companies` | `companies.notification_email` (e-mail dos alertas, opcional) |
| `2026_12_13_000007_create_notification_preferences` | `notification_preferences` (matriz sino/e-mail por tipo, uma linha por empresa) |
| `2026_12_13_000008_add_quotation_validity_days_to_companies` | `companies.quotation_validity_days` (validade da cotação por empresa) |

### Comandos

```bash
# Aplicar todas as migrations
cd backend
php artisan migrate

# Rollback completo (todas as migrations, não só as 14 iniciais)
php artisan migrate:reset

# Recriar banco do zero (dev)
php artisan migrate:fresh

# Seed após migrate
php artisan app:seed
# ou via start.sh que faz ambos automaticamente
```
