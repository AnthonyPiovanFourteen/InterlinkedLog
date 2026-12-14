# 02 — API REST

## Autenticação de endpoints

Todos os endpoints (exceto `POST /login` e `POST /tracking/webhook`) exigem
autenticação. O navegador usa o cookie `httpOnly` `auth_token` e envia o
`X-CSRF-Token` (cookie `csrf_token`) em métodos que alteram estado; clientes de
API podem usar `Authorization: Bearer {token}` e ficam isentos de CSRF. O login
devolve `token` para esses clientes e define os cookies para o navegador. O
webhook de entrada usa o token próprio da empresa no header `X-Webhook-Token`.

Base URL: `/api/v1`

### Limites de requisição

| Limite | Valor | Por |
|---|---|---|
| `POST /login` (`throttle:login`) | 5/min | IP |
| `POST /tracking/webhook` (`throttle:120,1`) | 120/min | IP |
| Grupo autenticado (`throttle:api`) | 60/min **e** 600/min | token de sessão / IP |
| `POST /support/chat` | 12 mensagens/min | usuário (no controller) |
| `POST /support/settings/ai-test` | 5/min | empresa (no controller) |

Estourou → `429`. O `throttle:api` roda antes do `auth.token` (prioridade de
middleware do Laravel), então ainda não conhece o usuário: a chave é o token de
sessão, com um teto mais largo por IP. Só por IP, todo mundo atrás do mesmo
endereço (escritório, proxy) dividiria as 60 requisições. Os limites que
dependem do usuário ou da empresa ficam no controller.

### Identificadores (UUID)

As chaves são `uuid` nativo no PostgreSQL:

- **Parâmetro de rota** malformado (`/contracts/abc`) → **404** já no roteador,
  sem chegar ao banco (`Route::patterns` no `AppServiceProvider`).
- **Id no corpo** (`carrier_id`, `quotation_id`, `entity_id`...) malformado →
  **422** (regra `uuid`).
- Uuid malformado que escape por outro caminho (filtro em query string, por
  exemplo) → **404** `"Registro não encontrado"` (SQLSTATE `22P02` tratado no
  `bootstrap/app.php`).

---

## Auth

| Método | Path | Auth | Descrição |
|--------|------|------|-----------|
| POST | `/login` | Público | Autentica e retorna token + dados do usuário |
| POST | `/logout` | Requer token | Invalida o token atual |
| GET | `/me` | Requer token | Retorna dados do usuário autenticado |

### DTOs

**POST `/login`** (JSON):
```json
{
  "email": "admin@interlinked.io",
  "password": "string"
}
```

**Resposta de login:**
```json
{
  "token": "64 chars hex",
  "user": {
    "id": "uuid",
    "name": "string",
    "email": "string",
    "role": "Admin | Usuário",
    "company_id": "uuid",
    "status": "Ativo | Inativo"
  }
}
```

O e-mail do login **não diferencia caixa** (`Admin@Empresa.com` entra na conta
`admin@empresa.com`); o banco garante unicidade em `lower(email)`.

> `POST /register` não existe mais — foi removido porque criava empresa e Admin
> sem aprovação (ver Changelog, "Segurança"). O primeiro acesso é criado por
> `php artisan app:create-admin`.

---

## Users

Prefixo: `/users` — `apiResource` completo (index, show, store, update, destroy)

| Método | Path | Quem | Descrição |
|--------|------|------|-----------|
| GET | `/users` | Qualquer usuário | Lista usuários da empresa (tenant-scoped) |
| GET | `/users/{id}` | Qualquer usuário | Detalha usuário |
| POST | `/users` | Admin | Cria usuário |
| PUT/PATCH | `/users/{id}` | Admin; usuário comum só o próprio | Atualiza usuário |
| DELETE | `/users/{id}` | Admin | Remove usuário |

**Permissões** (aplicadas no `UserController`):

| Situação | Resposta |
|---|---|
| Usuário comum cria, exclui ou edita outro usuário | `403` |
| Usuário comum envia `role` ou `status`, mesmo para si | `403` — edita só o próprio `name` |
| Admin muda o **próprio** `role` ou `status` | `422` "Não é possível alterar o próprio papel ou status" |
| Admin exclui o próprio usuário | `422` |

Antes da revisão de 2026-12-01 o `PUT` não conferia o papel: qualquer usuário
comum podia se promover a Admin.

Usuário que passa a `Inativo` (ou é excluído) perde a sessão na hora: o token é
revogado e qualquer requisição com ele devolve `401`.

---

## Companies

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/companies/{id}` | Retorna dados da empresa do usuário autenticado |
| GET | `/company/settings` | Validade da cotação da empresa |
| PUT | `/company/settings` | Atualiza a validade (Admin, 1 a 90 dias) |

---

## Carriers (Transportadoras)

Prefixo: `/carriers` — `apiResource` completo

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/carriers` | Lista o cadastro único de transportadoras, em ordem alfabética sem acento nem caixa |
| GET | `/carriers/lookup?cnpj=...` | Antes de cadastrar: já está no cadastro? Se não, dados da Receita |
| GET | `/carriers/{id}` | Detalha transportadora |
| POST | `/carriers` | Cadastra transportadora (CNPJ obrigatório e válido) |
| PUT/PATCH | `/carriers/{id}` | Atualiza ou completa transportadora |
| DELETE | `/carriers/{id}` | Remove transportadora — só se não estiver em uso |
| GET | `/carriers/{carrierId}/performance` | % entregas no prazo da transportadora |

> Transportadora é **cadastro único global**, compartilhado entre tenants — a
> "Transportadora XYZ" é a mesma empresa para todos. Escrita restrita a `Admin`.
> Quem é privado por tenant é a **tabela de frete** e a **credencial de API**,
> porque cada empresa negocia o próprio preço.
>
> **Identidade é a raiz do CNPJ** (8 primeiros caracteres): matriz e filiais são
> a mesma transportadora. Cadastro sem CNPJ (o catálogo de integráveis) é
> identificado pelo nome normalizado — sem acento, caixa, pontuação e sufixo
> societário. Homônimos com raízes diferentes são empresas diferentes.

Cada item traz o estado de integração:

```json
{
  "id": "uuid", "name": "Rodonaves", "legal_name": "Rodonaves Transportes ...",
  "cnpj": "...", "origin_city": "Ribeirão Preto", "origin_state": "SP",
  "status": "Ativa", "contact_name": "...", "contact_phone": "...", "contact_email": "...",
  "gateway": "rodonaves",   // adaptador que a atende, ou null
  "integrated": false       // se este tenant já configurou credencial
}
```

**POST `/carriers`** (JSON):
```json
{
  "name": "string",
  "legal_name": "string | null (razão social)",
  "cnpj": "string — validado com dígito verificador",
  "origin_city": "string",
  "origin_state": "string (2 chars)",
  "contact_name": "string | null",
  "contact_phone": "string | null",
  "contact_email": "string | null"
}
```

O CNPJ é aceito com ou sem máscara, no formato numérico ou no **alfanumérico**
da Receita (IN RFB 2.229/2024, emitido desde julho de 2026), e é gravado sempre
com a máscara canônica (`XX.XXX.XXX/XXXX-DV`).

| Situação | Resposta |
|---|---|
| CNPJ ausente ou com dígito verificador errado | `422` (`errors.cnpj`) |
| Já existe cadastro com a mesma raiz de CNPJ | `409` + `data` com o cadastro existente |
| Nome bate com um cadastro **sem** CNPJ | `409` + `data` com o cadastro existente |
| Um cadastro do catálogo sem CNPJ está contido no nome ou na razão social informados ("Braspress" em "Braspress Transportes Urgentes Ltda") | `409` + `data` com esse cadastro — o caminho é completá-lo com `PUT` |
| Outra requisição cadastrou o mesmo CNPJ ao mesmo tempo | `409` com o cadastro que venceu (o índice único decide; antes, `500`) |

```json
{
  "message": "Transportadora já está no cadastro único como \"Braspress\"",
  "data": { "id": "uuid", "name": "Braspress", "legal_name": "...", "cnpj": "...",
            "origin_city": "...", "origin_state": "SP", "status": "Ativa" }
}
```

**PUT/PATCH `/carriers/{id}`** aceita os mesmos campos (todos opcionais) mais
`status` (`Ativa` | `Inativa`). O cadastro é compartilhado por todas as
empresas, então a escrita tem regras próprias:

| Situação | Resposta |
|---|---|
| `cnpj` com dígito verificador errado (ou apagar um CNPJ preenchido) | `422` (`errors.cnpj`) |
| Renomear para o nome de um cadastro sem CNPJ, ou CNPJ cuja raiz já existe em outro cadastro | `409` + `data` com o cadastro existente |
| CNPJ novo (completar ou corrigir) cuja empresa na Receita não tem esse nome — nem como nome fantasia nem como razão social | `422` com `errors.cnpj` e `data.receita` (os dados oficiais do CNPJ) |
| **Outra empresa** usa a transportadora e a requisição altera campo já preenchido (renomear, inativar, corrigir o CNPJ, trocar contato...) | `409` com `data.fields` (os campos recusados) |
| Completar o CNPJ ao mesmo tempo que outra empresa | `409` para a segunda: "acabou de ser preenchido por outra empresa" |

- **Completar** (preencher campo vazio) é sempre permitido; **reativar**
  (`status: "Ativa"`) também — uma empresa não fica presa depois que outra
  inativou.
- O **CNPJ preenchido pode ser corrigido** enquanto nenhuma outra empresa usa a
  transportadora (tabela de frete, contrato, cotação ou credencial); se outra
  usa, `409` com `data.fields: ["cnpj"]`.
- A conferência na Receita é a da BrasilAPI. Com ela fora do ar, ou com o CNPJ
  ainda não publicado na base, não há como conferir e a alteração passa —
  limitação assumida.
- Completar o CNPJ é condicional no banco (`UPDATE ... WHERE cnpj = ''`): de
  duas empresas completando juntas, só uma grava.

```json
{
  "message": "Transportadora usada por outras empresas: só é possível completar dados em branco. Para deixar de usá-la, inative as suas tabelas de frete e integrações.",
  "data": { "fields": ["name", "status"] }
}
```

**DELETE `/carriers/{id}`** — o cadastro é de todas as empresas. Transportadora
em uso (por **qualquer** empresa) → `409`. As chaves estrangeiras de
`freight_tables`, `quotation_results`, `contracts` e `carrier_credentials` para
`carriers` são `RESTRICT`: mesmo que outra empresa passe a usar a transportadora
entre a contagem e o `DELETE`, o banco recusa e a resposta é o mesmo `409`.

```json
{
  "message": "Transportadora em uso (2 tabela(s) de frete, 1 contrato(s), 5 cotação(ões), 0 integração(ões)). Para deixar de usá-la, inative as suas tabelas de frete e integrações.",
  "data": { "usage": { "freight_tables": 2, "quotation_results": 5, "contracts": 1, "credentials": 0 } }
}
```

**GET `/carriers/lookup?cnpj=...`** — CNPJ inválido → `422`. Já cadastrado:

```json
{ "data": { "registered": { "id": "uuid", "name": "...", "cnpj": "...", "...": "..." }, "receita": null } }
```

Não cadastrado: dados públicos da Receita via BrasilAPI (cache de 30 dias,
timeout de 5 s). `receita: null` sem `message` significa CNPJ inexistente na
base. `incomplete` é o cadastro do catálogo **sem CNPJ** cujo nome está contido
no nome fantasia ou na razão social da Receita — a tela sugere completá-lo em
vez de criar outro (`null` quando não há):

```json
{
  "data": {
    "registered": null,
    "receita": {
      "cnpj": "XX.XXX.XXX/0001-XX", "legal_name": "...", "trade_name": "...",
      "city": "...", "uf": "SP", "phone": "(11) 1234-5678", "email": "...",
      "situation": "ATIVA"
    },
    "incomplete": { "id": "uuid", "name": "Braspress", "cnpj": "", "...": "..." }
  }
}
```

BrasilAPI indisponível (inclusive timeout ou falha de rede) → `200` com
`registered`, `receita` e `incomplete` nulos e `message` explicando; o cadastro
segue manual.

---

## Carrier Credentials (Credenciais de API)

Credenciais das transportadoras, **por tenant**. Escrita restrita a `Admin`.

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/carrier-credentials/gateways` | Gateways disponíveis e o que cada um exige |
| GET | `/carrier-credentials` | Credenciais do tenant |
| POST | `/carrier-credentials` | Configura integração |
| PATCH | `/carrier-credentials/{id}` | Atualiza segredos ou ativa/desativa |
| DELETE | `/carrier-credentials/{id}` | Remove integração |

**Os segredos NUNCA retornam numa resposta.** A listagem informa apenas quais
chaves estão preenchidas:

```json
{
  "id": "uuid", "carrier_id": "uuid", "gateway": "jamef", "active": true,
  "configured_secrets": ["username", "password", "documento_devedor"]
}
```

**GET `/carrier-credentials/gateways`** — o que cada adaptador declara. É o que
permite à interface montar o formulário sozinha:

```json
{
  "name": "jamef",
  "required_secrets": ["username", "password", "documento_devedor"],
  "secret_hints": {
    "documento_devedor": "CNPJ de quem paga o frete — normalmente o da sua própria empresa."
  },
  "documentation_url": "https://developers.jamef.com.br/documentacao"
}
```

**POST `/carrier-credentials`** (JSON):
```json
{
  "carrier_id": "uuid",
  "gateway": "jamef",
  "secrets": { "username": "...", "password": "...", "documento_devedor": "..." },
  "active": true
}
```

Segredo obrigatório ausente ou vazio → `422` com a lista do que falta.
Credencial já existente para a transportadora → `422`.

No `PATCH`, quando `secrets` vem, **substitui o conjunto inteiro** — mesclagem
parcial deixaria ambíguo se chave omitida significa manter ou apagar. Para só
desativar, envie apenas `active`.

---

## Freight Tables (Tabelas de Frete)

Prefixo: `/freight-tables` — `apiResource` completo

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/freight-tables` | Lista tabelas de frete |
| GET | `/freight-tables/{id}` | Detalha tabela com rotas, faixas de peso e taxas |
| POST | `/freight-tables` | Cria tabela de frete (upload `.xlsx` com 2 abas) |
| PUT | `/freight-tables/{id}` | Atualiza tabela |
| DELETE | `/freight-tables/{id}` | Remove tabela |

**POST `/freight-tables`** (`multipart/form-data`):
```
carrier_id:   uuid
name:         string
valid_from:   date (YYYY-MM-DD)
valid_until:  date (YYYY-MM-DD)
file:         .xlsx (2 abas: Rotas + Taxas)
```

A UF das rotas é gravada em maiúsculas (`"sp"` vira `"SP"`), e a busca da rota
normaliza a UF de quem pergunta — no PostgreSQL a comparação diferencia caixa.

Com mais de uma tabela **ativa** da mesma transportadora cobrindo a rota, a
cotação usa a vigente hoje e, entre as vigentes, a de início mais recente.
**Pendência conhecida:** a vigência não é filtro — se a única tabela ativa que
cobre a rota estiver vencida, ela ainda é usada.

---

## Quotations (Cotações)

> **A cotação chega em duas etapas.** O `POST` responde de imediato com os
> resultados das tabelas locais e despacha um job por transportadora integrada.
> O `GET /quotations/{id}` mostra os resultados crescendo, com `carriers.pending`
> dizendo quem ainda falta.

Cada resultado traz `source` (`tabela` ou `api`) e, quando vem de API, o
`gateway`, o `service` escolhido e o `protocol` da transportadora — sem isso não
há como auditar de onde saiu o preço de um contrato.

O `GET /quotations/{id}` acrescenta:

```json
{
  "results": [ /* reordenados a cada leitura: os de API chegam depois */ ],
  "carriers": {
    "pending": ["loggi"],
    "attempts": [
      { "gateway": "braspress", "status": "cotada", "message": null },
      { "gateway": "jadlog", "status": "nao_atende", "message": null },
      { "gateway": "rodonaves", "status": "indisponivel", "message": "Rodonaves (cotação) respondeu 503" }
    ]
  },
  "benchmark": { "sample": 4, "median_value": 412.5, "median_deadline": 3, "months": 6 }
}
```

| `status` | Significado |
|---|---|
| `pendente` | job despachado, ainda sem resposta |
| `cotada` | devolveu preço |
| `nao_atende` | resposta legítima de negócio — **não é erro** |
| `indisponivel` | falha da transportadora (timeout, 5xx, limite de requisições) |
| `erro` | falha nossa ou de configuração |

O `benchmark` é a mediana do que a empresa **efetivamente contratou** em rota
igual, com peso dentro de ±30%, nos últimos 6 meses. Mediana e não média porque
um frete atípico distorce.

A **validade** vem de `quotation_validity_days` da empresa (1 a 90, padrão 7) e
é gravada em `valid_until` na criação. Cotações já criadas mantêm o prazo
original. Taxas chamadas `frete_minimo` ou `cubagem` são ignoradas: o mínimo é
negociado com a transportadora e a cubagem já entra no peso faturável.


| Método | Path | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/quotations` | Requer token | Lista cotações da empresa com filtros |
| POST | `/quotations` | Requer token | Cria cotação e processa motor de preços |
| GET | `/quotations/{id}` | Requer token | Detalha cotação com resultados por transportadora |
| POST | `/quotations/{id}/cancel` | Requer token | Cancela cotação |
| POST | `/quotations/parse-xml` | Requer token | Extrai dados do XML da NF-e |

**POST `/quotations/parse-xml`** (`multipart/form-data`):
```
file: XML da NF-e
```

**Resposta de parse-xml:**
```json
{
  "nf_number": "string",
  "sender_cnpj": "string",
  "receiver_cnpj": "string",
  "origin_cep": "string",
  "destination_cep": "string",
  "origin_street": "string",
  "origin_number": "string",
  "origin_complement": "string",
  "origin_district": "string",
  "destination_street": "string",
  "destination_number": "string",
  "destination_complement": "string",
  "destination_district": "string",
  "weight": "float",
  "boxes": "int",
  "volume": "float",
  "cargo_value": "float"
}
```

**POST `/quotations`** (JSON):
```json
{
  "nf_number": "string",
  "sender_cnpj": "string",
  "receiver_cnpj": "string",
  "origin_cep": "string",
  "destination_cep": "string",
  "collection_date": "date | null",
  "modal": "rod | aer | flu | fer | null",
  "operation_type": "remessa | recebimento | transferencia | cotacao | ecommerce | outros | null",
  "freight_condition": "CIF | FOB | null",
  "origin_street": "string | null",
  "origin_number": "string | null",
  "origin_complement": "string | null",
  "origin_district": "string | null",
  "destination_street": "string | null",
  "destination_number": "string | null",
  "destination_complement": "string | null",
  "destination_district": "string | null",
  "weight": "float (obrigatório sem items)",
  "boxes": "int (obrigatório sem items)",
  "volume": "float (obrigatório sem items)",
  "cargo_value": "float (obrigatório sem items)",
  "items": [
    {
      "description": "string",
      "product_code": "string | null",
      "product_class": "string | null",
      "quantity": "float",
      "unit_value": "float",
      "weight": "float (kg por unidade)",
      "volume": "float | null (m³ por unidade)",
      "width": "float | null (m)",
      "height": "float | null (m)",
      "depth": "float | null (m)",
      "notes": "string | null"
    }
  ]
}
```

Quando `items` é enviado, os totais (`weight`, `boxes`, `volume`, `cargo_value`)
são calculados a partir dele e o peso faturável vira `max(peso real, volume ×
QUOTATION_CUBAGE_FACTOR)`. Sem `items`, o comportamento antigo (peso informado)
continua. O `quote_number` é gerado pelo servidor no formato
`COT-AAAAMMDD-XXXXXX`.

A resposta inclui `quote_number`, `collection_date`, `modal`, `operation_type`,
`freight_condition`, endereços, `items`, `cubage_factor`, `cubage_weight`,
`billable_weight`, além dos campos anteriores.

CEP fora do mapa local é resolvido pelo ViaCEP: CEP não encontrado → `422` com
o CEP na mensagem; ViaCEP indisponível (inclusive timeout ou falha de rede) →
`503`, nunca `500`.

Limites (os das colunas; acima deles o PostgreSQL recusaria o INSERT): `weight`
até 999.999,99 kg, `volume` até 99.999,999 m³, `cargo_value` até
R$ 99.999.999,99 e `boxes` até 100.000. Fora disso → `422` no campo. Os mesmos
limites valem para a cotação feita pelo chat. Em `GET /quotations`, `search` e
`status` precisam ser texto (`?search[]=x` → `422`).

Tabela de frete: faixas de peso até 999.999,99 kg, valores e taxas até
R$ 99.999.999,99, percentual até 100 e prazo da rota até 365 dias. Opção de
cotação cujo total passaria de R$ 99.999.999,99 fica fora do resultado.

**Resposta de cotação (GET `/quotations/{id}`):**
```json
{
  "id": "uuid",
  "nf_number": "string",
  "origin_city": "string",
  "destination_city": "string",
  "destination_state": "string",
  "weight": "float",
  "cargo_value": "float",
  "status": "VALIDA | CONTRATADA | EXPIRADA | CANCELADA",
  "valid_until": "date",
  "results": [
    {
      "id": "uuid",
      "carrier_id": "uuid",
      "carrier_name": "string",
      "freight_value": "float",
      "fees": "float",
      "final_value": "float",
      "deadline": "int (dias)",
      "fees_breakdown": {
        "ad_valorem": "float",
        "gris": "float",
        "despacho": "float",
        "pedagio": "float",
        "tde": "float"
      }
    }
  ]
}
```

**Filtros GET `/quotations`:**

| Parâmetro | Tipo | Descrição |
|-----------|------|-----------|
| `status` | string | `VALIDA`, `CONTRATADA`, `EXPIRADA`, `CANCELADA` |
| `page` | int | Paginação |

---

## Contracts (Contratações)

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/contracts` | Lista contratos da empresa |
| POST | `/contracts` | Cria contrato a partir de cotação |
| GET | `/contracts/{id}` | Detalha contrato |
| GET | `/contracts/{id}/pdf` | Download da Solicitação de Coleta (PDF) |
| PATCH | `/contracts/{id}/cte` | Registra número do CT-e |
| POST | `/contracts/{id}/cancel` | Cancela contrato |

**POST `/contracts`** (JSON):
```json
{
  "quotation_id": "uuid",
  "carrier_id": "uuid"
}
```

Os dois são validados como `uuid` (malformado → `422`).

**PATCH `/contracts/{id}/cte`** (JSON):
```json
{
  "cte_number": "string"
}
```

**Resposta de contrato:**
```json
{
  "id": "uuid",
  "carrier_name": "string",
  "nf_number": "string",
  "origin_city": "string",
  "destination_city": "string",
  "destination_state": "string",
  "freight_value": "float",
  "fees": "float",
  "final_value": "float",
  "deadline": "int",
  "status": "Aguardando Transportadora | Em Andamento | Entregue | Cancelado",
  "document_number": "string",
  "cte_number": "string | null",
  "cancelled_at": "datetime | null",
  "cancel_reason": "string | null"
}
```

---

## Carrier Invoices (Faturas de Frete)

Controle de **contas a pagar** de frete. Todas as rotas são restritas a
**Admin** e filtradas pela empresa do token.

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/carrier-invoices/summary` | Resumo (em aberto, vencidas, pagas no mês, divergências) |
| GET | `/carrier-invoices` | Lista faturas; filtros `status`, `search`, `carrier_id`, `due_from`, `due_to`, `overdue` |
| POST | `/carrier-invoices` | Registra fatura com itens vinculados a contratos |
| GET | `/carrier-invoices/{id}` | Detalha fatura, itens e pagamentos |
| PUT | `/carrier-invoices/{id}` | Atualiza fatura antes da aprovação |
| POST | `/carrier-invoices/{id}/approve` | Aprova a fatura |
| POST | `/carrier-invoices/{id}/pay` | Registra pagamento total ou parcial |
| POST | `/carrier-invoices/{id}/dispute` | Contesta a fatura com motivo |
| POST | `/carrier-invoices/{id}/cancel` | Cancela a fatura com motivo |
| POST | `/carrier-invoices/{id}/attachment` | Envia anexo (`file`: PDF/XML/JPG/PNG, até 10 MB) |
| GET | `/carrier-invoices/{id}/attachment` | Baixa o anexo |

**Status:** `RECEBIDA`, `EM_CONFERENCIA`, `APROVADA`, `CONTESTADA`, `PAGA`,
`CANCELADA`. “Vencida” é derivado do `due_date`, não é status.

**POST `/carrier-invoices`** (JSON):
```json
{
  "carrier_id": "uuid",
  "invoice_number": "12345",
  "series": "1",
  "issued_at": "2026-12-01",
  "due_date": "2026-12-15",
  "original_due_date": "2026-12-15",
  "payment_method": "BOLETO",
  "notes": "opcional",
  "items": [
    {
      "contract_id": "uuid",
      "charged_value": 180.64,
      "approved_value": 180.64,
      "cte_number": "opcional",
      "notes": "opcional"
    }
  ]
}
```

O `calculated_value` de cada item vem do `final_value` do contrato. Todos os
contratos precisam ser da transportadora informada e da mesma empresa.

**POST `/carrier-invoices/{id}/pay`** (JSON):
```json
{
  "amount": 90.32,
  "paid_at": "2026-12-10",
  "method": "PIX",
  "reference": "opcional",
  "notes": "opcional"
}
```

Formas de pagamento: `PIX`, `BOLETO`, `TRANSFERENCIA`, `DINHEIRO`, `OUTRO`.
Pagamento parcial mantém o status `APROVADA`; quando a soma atinge o valor
aprovado, vira `PAGA`. **Cada item precisa estar vinculado a um contrato com
POD**: sem comprovante de entrega, o pagamento responde `422` com a NF
pendente. O detalhe da fatura expõe `contract_has_pod` por item. Não há
integração bancária, ERP ou emissão fiscal.

---

## Fiscal Documents (NF-e/CT-e)

Recebimento e consulta de XML já autorizado/protocolado. **Não emite** documento
fiscal. Leitura liberada para a empresa; upload e vínculo restritos a **Admin**.

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/fiscal-documents` | Lista; filtros `type` (`NFE`/`CTE`), `search`, `contract_id`, `issued_from`, `issued_to` |
| POST | `/fiscal-documents` | Importa XML (`multipart/form-data`) |
| GET | `/fiscal-documents/{id}` | Detalha documento |
| PATCH | `/fiscal-documents/{id}/contract` | Vincula/desvincula contrato |
| GET | `/fiscal-documents/{id}/xml` | Baixa o XML original |

**POST `/fiscal-documents`** (`multipart/form-data`):
```
type: NFE | CTE
file: XML autorizado/protocolado
contract_id: uuid | opcional
```

**PATCH `/fiscal-documents/{id}/contract`** (JSON):
```json
{ "contract_id": "uuid | null" }
```

**Resposta:**
```json
{
  "id": "uuid",
  "type": "NFE | CTE",
  "access_key": "44 dígitos",
  "series": "string | null",
  "number": "string | null",
  "issued_at": "datetime | null",
  "status": "AUTORIZADA | CANCELADA | INUTILIZADA | DESCONHECIDA",
  "issuer_cnpj": "string | null",
  "issuer_name": "string | null",
  "recipient_cnpj": "string | null",
  "recipient_name": "string | null",
  "total_value": "float | null",
  "weight": "float | null",
  "volume": "float | null",
  "item_count": "int | null",
  "nfe_keys": ["44 dígitos (CT-e)"],
  "contract_id": "uuid | null",
  "has_xml": true,
  "xml_name": "string | null"
}
```

O parser extrai a chave de acesso, série, número, emissão, emitente,
destinatário, valor, peso e itens do XML da NF-e; no CT-e, extrai também as
chaves das NF-e vinculadas. Documento repetido (mesma chave/tipo/empresa) → 422.

---

## Notifications (Notificações)

Notificações in-app da empresa (entrega, ocorrência, comprovante e atraso).

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/notifications` | Lista as 50 mais recentes; `?unread=1` filtra não lidas |
| GET | `/notifications/settings` | E-mails que recebem os alertas e matriz por tipo |
| PUT | `/notifications/settings` | Define/limpa e-mails e matriz (Admin) |
| GET | `/notifications/unread-count` | Contador de não lidas |
| PATCH | `/notifications/{id}/read` | Marca uma como lida |
| POST | `/notifications/read-all` | Marca todas como lidas |

As notificações são criadas por evento de rastreio (`Entregue`/ocorrência),
upload de POD e pelo comando `tracking:alerts` (atraso, no máximo uma por
contrato a cada 24h).

**PUT `/notifications/settings`** recebe
`{ "notification_email": "alertas@empresa.com, financeiro@empresa.com", "preferences": { ... } }`;
os e-mails são separados por vírgula; `null` ou vazio desliga o canal. O e-mail
sai pelo `worker` (`SendNotificationEmailJob`) com o SMTP do servidor.

O **sino é sempre gravado** e não pode ser desligado. A matriz `preferences`
controla apenas o e-mail, por tipo (`RASTREIO`, `ENTREGA`, `ATRASO`, `POD`):

```json
{
  "notification_email": "alertas@empresa.com, financeiro@empresa.com",
  "preferences": {
    "RASTREIO": { "in_app": true, "email": false },
    "ENTREGA": { "in_app": true, "email": true },
    "ATRASO": { "in_app": true, "email": true },
    "POD": { "in_app": true, "email": true }
  }
}
```

Sem linha salva, o e-mail vem ligado para **ENTREGA, ATRASO e POD** e desligado
para **RASTREIO**; `in_app` é sempre `true`. A escrita é só de Admin; a leitura
é da empresa. Chaves fora dos quatro tipos ou canal faltando → `422`.

---

## Tracking (Rastreamento)

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/tracking` | Lista contratos com eventos, status e POD |
| GET | `/tracking/{contractId}` | Eventos de um contrato específico |
| POST | `/tracking/{contractId}/events` | Adiciona evento — **só em contrato manual** |
| PATCH | `/tracking/{contractId}/events/{eventId}` | Registra observação — vale nos dois modos |
| POST | `/tracking/{contractId}/pod` | Anexa comprovante de entrega (PDF/JPG/PNG, 10 MB) |
| GET | `/tracking/{contractId}/pod` | Baixa o comprovante |
| POST | `/tracking/import` | Importa CSV de eventos (Admin, até 1.000 linhas) |
| POST | `/tracking/webhook-token` | Gera/regenera o token de entrada (Admin) |

### Importação CSV de rastreio

`POST /api/v1/tracking/import` (`multipart/form-data`, Admin) recebe `file` CSV
de até 2 MB e 1.000 linhas. Cabeçalho obrigatório: `title`, `date`, `time` e ao
menos um identificador (`contract_id`, `document_number`, `nf_number` ou
`cte_number`). Opcionais: `observation`, `external_id`.

```csv
nf_number,title,date,time,observation,external_id
000123,Coletado,13/12/2026,08:00,Coleta ok,csv-1
000123,Entregue,13/12/2026,10:30,Recebido,csv-2
```

Cada linha vira um evento manual idempotente pelo `external_id` (sem ele, o
sistema deriva um hash). O status só avança e as notificações seguem as regras
do evento manual. Só contratos em modo manual são aceitos. Resposta:

```json
{ "data": { "imported": 2, "skipped": 0, "errors": [ { "line": 3, "message": "Contratação não encontrada nesta empresa." } ] } }
```

### Webhook de entrada (transportadora/ERP)

Endpoint **público**, autenticado pelo cabeçalho `X-Webhook-Token` (token por
empresa, guardado como hash e exibido uma única vez):

```http
POST /api/v1/tracking/webhook
X-Webhook-Token: <token>
Content-Type: application/json

{
  "contract_id": "uuid | opcional",
  "document_number": "SC-... | opcional",
  "nf_number": "123 | opcional",
  "cte_number": "CTE-... | opcional",
  "events": [
    {
      "title": "Entregue",
      "date": "2026-12-13",
      "time": "10:30",
      "observation": "opcional",
      "external_id": "evt-1"
    }
  ]
}
```

Informe `contract_id` ou um dos identificadores. `external_id` é obrigatório e
idempotente (o reenvio não duplica nem troca o id do evento). O evento entra
com origem `api`, atualiza o status da contratação, cria notificação e aparece
no rastreamento. O status só avança: evento atrasado não regride a etapa e
contrato cancelado não muda. Token inválido → `401`; contratação de outra
empresa → `404`; payload inválido → `422`; acima de 120 requisições por minuto
por IP → `429`.

> **Automático e manual não se misturam.** O modo é definido na contratação e
> não muda: `automatico` quando a transportadora tem API com credencial ativa,
> `manual` caso contrário.
>
> Em contrato automático, `POST .../events` devolve **422** — quem alimenta é o
> sincronismo (`php artisan tracking:sync`, agendado a cada 30 min). O único
> input manual permitido ali é a observação.

**POST `/tracking/{contractId}/events`** (JSON):
```json
{
  "title": "string (ex: 'Coletado', 'Em Rota', qualquer texto livre)",
  "date": "date (YYYY-MM-DD)",
  "time": "string (HH:MM)",
  "observation": "string | null"
}
```

**Status sugeridos (não obrigatórios):**
```
Coleta Agendada → Coletado → Em Rota → Chegou ao Destino → Saiu para Entrega → Entregue
```

---

## Reports (Relatórios)

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/reports/dashboard` | KPIs + taxa de conversão + gráficos + mapa de rotas |
| GET | `/reports/detailed` | Ranking de transportadoras + rotas + valores detalhados |
| GET | `/carriers/{carrierId}/performance` | % de entregas no prazo da transportadora |

**Resposta `/reports/dashboard`:**
```json
{
  "total_quotations": "int",
  "total_contracts": "int",
  "total_freight_value": "float",
  "top_carrier": "string",
  "conversion_rate": "float (%)",
  "avg_ticket": "float",
  "savings": "float",
  "avg_deadline": "float",
  "quotation_status": { "VALIDA": "int", "CONTRATADA": "int", ... },
  "top_carriers": [{ "name": "string", "count": "int" }],
  "routes": [{ "origin": "string", "destination": "string", "count": "int" }]
}
```

---

## Audit Logs

| Método | Path | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/audit-logs` | Requer token | Lista registros de auditoria da empresa |
| POST | `/audit-logs` | Requer token | Registra entrada de auditoria |

---

## System Logs

| Método | Path | Auth | Descrição |
|--------|------|------|-----------|
| GET | `/system-logs` | Requer token | Lista logs do sistema da empresa |
| POST | `/system-logs` | Requer token | Registra log de sistema |

---

## Atendimento (chat com IA)

Chat com IA dentro da plataforma: cada usuário conversa com o assistente sobre
os dados da própria empresa (empresa e usuário vêm do token, não do que ele
escreve); quando a IA passa a conversa, o administrador da empresa responde.
Todos os endpoints exigem token e estão no grupo `throttle:api`.

| Método | Path | Quem | Descrição |
|--------|------|------|-----------|
| GET | `/support/chat` | Qualquer usuário | Conversa aberta do usuário logado, com as mensagens, ou `null` |
| POST | `/support/chat` | Qualquer usuário | Envia uma mensagem ao assistente (abre conversa se não houver) |
| POST | `/support/chat/new` | Qualquer usuário | "Nova conversa": encerra a aberta |
| GET | `/support/conversations` | Admin: todas da empresa; usuário: só as próprias | Lista (`?status=ia\|humano\|encerrada`) |
| GET | `/support/conversations/{id}` | Admin; usuário só a própria | Conversa com as mensagens |
| PATCH | `/support/conversations/{id}` | Admin | Assumir, devolver à IA ou encerrar |
| POST | `/support/conversations/{id}/reply` | Admin | Resposta do administrador (responder é assumir) |
| GET | `/support/settings` | Qualquer usuário (URL e segredo do webhook só para Admin) | Motor do chat e webhook |
| PUT | `/support/settings` | Admin | URL do webhook e novo segredo |
| POST | `/support/settings/webhook-test` | Admin | Envia o evento `ping` ao webhook da empresa |
| POST | `/support/settings/ai-test` | Admin | Testa o provedor de IA |

### Conversa

```json
{
  "id": "uuid",
  "status": "ia | humano | encerrada",
  "user_id": "uuid | null",
  "user_name": "string | null",
  "awaiting_reply": true,
  "last_message_at": "datetime",
  "created_at": "datetime",
  "messages": [
    { "id": "uuid", "author": "usuario | assistente | atendente", "body": "string",
      "created_at": "datetime" }
  ]
}
```

`ia`: o assistente responde; `humano`: a IA passou a conversa (ou o
administrador assumiu) e só o administrador responde; `encerrada`: fim.
`assistente` é a IA (ou as regras); `atendente` é o administrador.
`awaiting_reply: true` indica que a IA ainda está respondendo (a resposta é
gerada na fila) — a tela consulta de novo. `user_id`/`user_name` ficam `null`
quando o usuário foi excluído: a conversa continua no histórico. A listagem
traz `last_message` no lugar de `messages` (até 200 conversas, da mais recente
para a mais antiga).

- **GET `/support/chat`** → `{ "data": <conversa> | null }`. `null` quando o
  usuário não tem conversa aberta, ou quando a aberta está com a IA e parada há
  mais de 24h — a tela começa em branco e a próxima mensagem encerra a antiga e
  abre outra. Conversa esperando o administrador não expira.
- **POST `/support/chat`** — `{ "message": "string (até 2000)" }` → `201` com a
  conversa e as mensagens. A mensagem entra na conversa aberta do usuário — uma
  por usuário: uma trava impede que duas mensagens simultâneas (duas abas)
  abram duas — ou numa nova. Com a conversa em `ia`, a resposta é gerada na fila
  e `awaiting_reply` fica `true` até ela chegar; em `humano`, a mensagem só é
  registrada, e quem responde é o administrador. Mais de **12 mensagens por
  minuto** do mesmo usuário → `429` "Muitas mensagens seguidas. Aguarde N
  segundos." (cada mensagem gasta chamadas ao provedor de IA, e os planos
  gratuitos limitam por minuto). Mensagem vazia ou longa demais → `422`.
- **POST `/support/chat/new`** → `{ "data": null }`. Encerra a conversa aberta,
  se houver; a próxima mensagem abre outra.
- **GET `/support/conversations`** — `status` fora da lista → `422`.
- **GET `/support/conversations/{id}`** — conversa de outra empresa, ou de outro
  usuário para quem não é admin → `404`, como se não existisse.
- **PATCH `/support/conversations/{id}`** — `{ "status": "ia | humano | encerrada" }`,
  só Admin (`403`). Em `humano` a IA não responde. Conversa `encerrada` não
  volta → `422` "Conversa encerrada não pode ser reaberta" (reabrir daria duas
  conversas abertas ao mesmo usuário); a condição está no próprio `UPDATE`, e
  vale também se o usuário clicar em **Nova conversa** entre a leitura e a
  gravação. Encerrar vale sempre. Grava só o status — não regrava
  `awaiting_reply` a partir de uma leitura antiga. Devolve a conversa sem
  `messages`.
- **POST `/support/conversations/{id}/reply`** — `{ "message": "string (até 4000)" }`,
  só Admin (`403`). Passa a conversa para `humano` (só a partir de `ia` ou
  `humano`) e, se conseguiu, registra a mensagem como `atendente`. Conversa
  encerrada, inclusive nesse meio tempo → `422` "Conversa encerrada", sem
  gravar nada. Responde `201` com a conversa.

**O que o assistente faz.** Ferramentas sobre os dados da empresa da conversa:
`consultar_entrega` (pelo número da NF, da SC `SC-AAAAMMDD-NNNN` ou do CT-e),
`listar_contratacoes`, `cotar_frete` (gera uma cotação válida por 7 dias, em
nome do usuário), `contratar_frete` (só com `usuario_confirmou=true`, em duas
etapas: a primeira chamada só registra a proposta e pede a confirmação; o
frete é contratado na resposta do usuário à pergunta) e
`transferir_para_atendente`. A cada uso o servidor reconfere que o usuário da
conversa existe, é da empresa e está `Ativo` — inativar alguém corta o acesso
na hora. As permissões são aplicadas no servidor, não no prompt.

### Configuração

**GET `/support/settings`**:
```json
{
  "data": {
    "assistant": {
      "engine": "ia | regras",
      "provider": "openrouter | gemini | custom | null",
      "model": "openrouter/free | null",
      "fallback_provider": "gemini | null"
    },
    "webhook": {
      "url": "string | null (só para Admin)",
      "configured": true,
      "secret": "whsec_1234… (prefixo, só para Admin)",
      "events": ["contrato.criado", "rastreio.atualizado"]
    }
  }
}
```

`engine: "ia"` quando há `LLM_API_KEY` no servidor; `regras` sem ela (`provider`
e `model` vêm `null`). A chave nunca aparece em resposta.

**PUT `/support/settings`** (JSON, só `Admin`; campos opcionais):
```json
{
  "webhook_url": "https://... | null",
  "regenerate_webhook_secret": true
}
```

- `webhook_url` precisa apontar para endereço público: **todos** os IPs do host
  públicos (IPv4 embutido em IPv6 e CGNAT contam como internos), HTTPS em
  produção (HTTP só fora dela) e sem usuário/senha na URL. Senão → `422` em
  `errors.webhook_url`. `null` remove a URL e o segredo.
- Ao salvar uma URL de webhook sem segredo, ou com `regenerate_webhook_secret`,
  é gerado um segredo `whsec_...`, devolvido **inteiro só nesta resposta**
  (`data.webhook.secret`). Depois aparece apenas o prefixo.

**POST `/support/settings/webhook-test`** → `{ "data": { "status": 200, "ok": true } }`
(`status` é o HTTP devolvido pelo sistema da empresa; `0` sem conexão, ou se o
host passou a resolver para endereço interno). Sem URL configurada → `422`.

**POST `/support/settings/ai-test`** — só Admin (`403`), até 5 por minuto por
empresa (`429` "Aguarde N segundos para testar de novo."). Faz uma chamada
curta ao provedor **com as mesmas 5 ferramentas do chat**: o teste só passa se
o provedor e o modelo aceitam o que o chat envia de fato.

```json
{
  "data": {
    "engine": "ia", "provider": "openrouter", "model": "openrouter/free",
    "ok": true, "message": "openrouter/free respondeu", "latency_ms": 1840
  }
}
```

Sem `LLM_API_KEY`: `ok: false` e a mensagem "Sem LLM_API_KEY no servidor: o
chat responde pelo assistente por regras." Provedor recusou: `ok: false` com o
erro dele (`"Provedor de IA respondeu 401: ..."`).

---

## Webhook para o sistema da empresa (saída)

Integração sistêmica: com `webhook_url` configurada, o InterlinkedLog faz um
`POST` JSON a cada evento, **depois do commit** da operação que o gerou.

| Evento | Quando |
|---|---|
| `contrato.criado` | Contratação — pela tela, pela API ou pelo chat com IA |
| `rastreio.atualizado` | Novo evento de rastreio — manual ou do sincronismo |
| `ping` | Botão de teste (`POST /support/settings/webhook-test`) |

Cabeçalhos:

```
Content-Type: application/json
X-InterlinkedLog-Event:     contrato.criado
X-InterlinkedLog-Delivery:  <uuid da entrega — use para deduplicar>
X-InterlinkedLog-Signature: sha256=<hex do HMAC-SHA256 do corpo com o segredo whsec_...>
```

Corpo:

```json
{
  "evento": "rastreio.atualizado",
  "empresa_id": "uuid",
  "enviado_em": "2026-12-01T13:00:00+00:00",
  "dados": {
    "contrato": {
      "id": "uuid", "documento": "SC-20261201-0001", "nf": "000123",
      "transportadora": "Braspress", "origem": "Marília", "destino": "Curitiba/PR",
      "status": "Em Andamento", "prazo_dias": 3, "valor": 412.5, "cte": null
    },
    "evento": { "titulo": "Coletado", "data": "2026-12-01", "hora": "09:30",
                "observacao": null, "origem": "manual" }
  }
}
```

Em `contrato.criado`, `dados` é o próprio objeto do contrato. Para validar,
calcule o HMAC-SHA256 do corpo **bruto** com o segredo e compare com o
cabeçalho. Resposta fora de 2xx → até 3 tentativas (nova tentativa em 10 s e
60 s); a falha nunca desfaz a contratação nem o rastreio.

O envio confere a URL de novo (o DNS pode ter mudado desde que foi salva):
host que passou a resolver para endereço interno não recebe nada. A conexão vai
ao IP conferido (fixado com `CURLOPT_RESOLVE`) e **redirecionamento não é
seguido** — um `3xx` conta como recusa. Falha inesperada no envio é registrada
no log e retentada como as demais.

---

## Tabela Resumo Rápida

| Prefixo | Controller | Endpoints | Auth |
|---------|-----------|-----------|------|
| `/login` | AuthController | 1 | Público |
| `/logout`, `/me` | AuthController | 2 | Requer token |
| `/users` | UserController | 5 (CRUD) | Requer token (escrita: Admin; usuário comum edita só o próprio nome) |
| `/companies` | CompanyController | 1 (show) | Requer token |
| `/company/settings` | CompanySettingsController | 2 | Requer token (escrita: Admin) |
| `/carriers` | CarrierController | 5 + lookup + performance | Requer token |
| `/freight-tables` | FreightTableController | 5 (CRUD) | Requer token |
| `/quotations` | QuotationController | 5 | Requer token |
| `/contracts` | ContractController | 6 | Requer token |
| `/carrier-invoices` | CarrierInvoiceController | 11 | Requer token (Admin) |
| `/fiscal-documents` | FiscalDocumentController | 5 | Requer token (leitura: empresa; upload/vínculo: Admin) |
| `/notifications` | NotificationController | 4 | Requer token |
| `/notifications/settings` | NotificationSettingsController | 2 | Requer token (escrita: Admin) |
| `/tracking` | TrackingController | 6 | Requer token |
| `/tracking/import` | TrackingController | 1 | Requer token (Admin) |
| `/tracking/webhook` | TrackingWebhookController | 1 | Público (`X-Webhook-Token`) |
| `/tracking/webhook-token` | TrackingWebhookController | 1 | Requer token (Admin) |
| `/reports` | ReportController | 2 | Requer token |
| `/audit-logs` | AuditLogController | 2 | Requer token |
| `/system-logs` | SystemLogController | 2 | Requer token |
| `/support/chat`, `/support/conversations` | SupportController | 7 | Requer token (mudar status e responder: Admin) |
| `/support/settings` | SupportSettingsController | 4 | Requer token (escrita e testes: Admin) |
