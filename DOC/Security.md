# 05 — Segurança

## Autenticação por Cookie e Token

### Fluxo de Login

```mermaid
sequenceDiagram
    participant Cliente
    participant Frontend
    participant Backend
    participant PostgreSQL

    Cliente->>Frontend: POST /login {email, password}
    Frontend->>Backend: POST /api/v1/login (JSON)
    Backend->>PostgreSQL: SELECT * FROM users WHERE lower(email) = ?
    PostgreSQL-->>Backend: user row
    Backend->>Backend: password_verify(password, bcrypt_hash)
    Backend->>Backend: bin2hex(random_bytes(32)) → token (64 chars hex)
    Backend->>PostgreSQL: cache user_token:{token} → user_id (TTL 1 dia)
    Backend-->>Frontend: { token, user } + Set-Cookie auth_token (httpOnly) e csrf_token
    Frontend->>Frontend: guarda apenas o usuário em memória (sem token no localStorage)
    Frontend-->>Cliente: Redireciona para /
```

### Token

| Propriedade | Detalhe |
|-------------|---------|
| Formato | 64 caracteres hexadecimais (`bin2hex(random_bytes(32))`) |
| Armazenamento | Cache do Laravel (`user_token:{token}` → id do usuário) — no compose, a tabela `cache` do PostgreSQL. Uma sessão ativa por usuário (`user_id_token:{id}`) |
| Persistência no cliente | Cookie `auth_token` **httpOnly**, `SameSite=Lax` (e `Secure` em HTTPS). O cookie `csrf_token` é legível pelo JS para o double-submit. O JSON do login ainda devolve `token` para clientes de API |
| Renovação | Novo token gerado a cada login; logout invalida o token atual e expira os cookies |
| Expiração | 1 dia (TTL do cache e do cookie), ou antes por logout ou novo login |

### Verificação (a cada request autenticado)

```
1. TokenAuthMiddleware lê o Bearer (API) ou o cookie auth_token (navegador)
2. Se veio de cookie e o método altera estado, exige X-CSRF-Token == cookie csrf_token → 419
3. TokenAuthService::validateToken() → cache user_token:{token} → usuário
4. Se não encontrado, ou usuário não está mais Ativo → 401 "Token inválido ou expirado"
5. Se encontrado → injeta user_id + company_id + role no request
6. TenantMiddleware verifica que company_id está presente → 403 se ausente
```

Inativar ou excluir um usuário revoga o token dele na hora (`setToken(null)`), e
o passo 4 confere o status a cada requisição: o acesso cai imediatamente, não
quando o token expirar.

### CSRF

Requisições autenticadas por cookie e com método `POST`, `PUT`, `PATCH` ou
`DELETE` exigem o header `X-CSRF-Token` igual ao cookie `csrf_token`
(double-submit). Clientes que usam `Authorization: Bearer` são isentos, porque
não dependem de cookie ambiente. Sem o header (ou com valor diferente) → `419`.

---

## Autorização (Roles)

| Role | Descrição | Acesso |
|------|-----------|--------|
| `Admin` | Administrador | Todos os endpoints + Usuários, Auditoria, Logs, escrita no cadastro de transportadoras, configuração do Atendimento (webhook, Testar IA) e todas as conversas da empresa (assumir, responder, encerrar) |
| `Usuário` | Operador | Painel, Cotações, Contratações, Rastreamento, Transportadoras (leitura), chat com o assistente e o próprio histórico de conversas; edita só o próprio nome |

### Verificação de role nos controllers

```php
// Exemplo em UserController
private function isAdmin(Request $request): bool
{
    return $request->attributes->get('user_role') === Role::ADMIN;
}

if (! $this->isAdmin($request)) {
    return response()->json(['message' => 'Acesso restrito a administradores'], 403);
}
```

### Usuários: quem altera o quê

Até a revisão de 2026-12-01, o `PUT /users/{id}` não conferia o papel de quem
chamava: **qualquer usuário comum podia se promover a Admin** (bug anterior,
corrigido). As regras agora, no `UserController`:

| Ação | `Admin` | `Usuário` |
|---|:-:|:-:|
| Criar ou excluir usuário | ✅ (não exclui a si mesmo — `422`) | `403` |
| Mudar `role` ou `status` de outro usuário | ✅ | `403` |
| Mudar o **próprio** `role` ou `status` | `422` — a empresa não pode ficar sem administrador | `403` |
| Editar o próprio nome | ✅ | ✅ |
| Editar o nome de outro usuário | ✅ | `403` |

---

## Tenant Isolation (Multi-tenant)

Toda operação de leitura e escrita é automaticamente escopada por `company_id`.

```
TokenAuthMiddleware injeta company_id do token no request
                    ↓
Todos os repositórios usam company_id em toda query
                    ↓
Usuário nunca visualiza dados de outra empresa
```

**Exemplo no repositório:**
```php
// EloquentQuotationRepository
public function findByCompany(string $companyId): array {
    return QuotationModel::where('company_id', $companyId)->get()->...
}
```

**Princípio:** nenhum endpoint retorna dados sem filtrar por `company_id`. Um usuário com token válido de empresa A **nunca** acessa dados da empresa B.

---

## Senhas

| Aspecto | Implementação |
|---------|--------------|
| Algoritmo | `PASSWORD_BCRYPT` via `password_hash()` do PHP |
| Rounds | 12 (configurado em `.env` como `BCRYPT_ROUNDS=12`) |
| Verificação | `password_verify($input, $hash)` |
| Sem política de complexidade no login | Senhas legadas continuam funcionando |

---

## Middleware Stack (ordem de execução)

```
Requisição HTTP
    ↓
ForceJsonMiddleware
    → Força Content-Type: application/json (JSON_UNESCAPED_UNICODE)
HandleCors (global)
    → CORS restrito ao APP_URL / CORS_ALLOWED_ORIGINS
    ↓
ThrottleRequests (throttle:api)
    → Roda ANTES do TokenAuth (prioridade de middleware do Laravel)
    → 60/min por token de sessão e 600/min por IP → 429
    ↓
TokenAuthMiddleware
    → Valida Bearer token
    → Injeta user_id, company_id, user_role no request
    → 401 se token ausente ou inválido
    ↓
TenantMiddleware
    → Verifica que company_id está presente no request
    → 403 se ausente (não deveria ocorrer após TokenAuth)
    ↓
Controller
```

---

## Rate limiting

| Limite | Valor | Chave | Onde |
|---|---|---|---|
| `login` | 5/min | IP | `AppServiceProvider` |
| `tracking/webhook` (entrada) | 120/min | IP | `routes/api.php` (`throttle:120,1`) |
| `api` (grupo autenticado) | 60/min **e** 600/min | token de sessão / IP | `AppServiceProvider` |
| Mensagens do chat | 12/min | usuário | `SupportController::send` |
| Testar IA | 5/min | empresa | `SupportSettingsController::testAssistant` |
| Chamadas ao provedor de IA | 100/h (`LLM_COMPANY_CALLS_PER_HOUR`) | empresa | `OpenAiCompatibleAssistant` — acima disso, aquela empresa é atendida pelas regras |

A prioridade de middleware do Laravel roda o `ThrottleRequests` antes do
`auth.token`: quando o limitador `api` é avaliado, ainda não há usuário no
request. Antes ele usava o IP como chave — na prática, todo mundo atrás do mesmo
endereço (escritório, proxy, NAT) dividia 60 requisições por minuto, e o chat,
que consulta a resposta a cada poucos segundos, esgotava isso para a empresa inteira. Agora
a chave é o token de sessão (`sha1` do Bearer; sem token, o IP), com um teto
mais largo por IP — sem ele, como o token ainda não foi validado, quem mandasse
um Bearer diferente a cada requisição escaparia do limite. Os limites que precisam do usuário
(chat) ou da empresa (Testar IA) ficam no controller, onde ele já é conhecido.
Estourou → `429`.

---

## Logout

```php
// TokenAuthService::logout()
public function logout(string $token): void {
    $user = $this->userRepository->findByToken($token);
    if ($user) {
        $this->userRepository->setToken($user->id, null); // remove o token do cache
    }
}
```

O token é imediatamente invalidado: qualquer requisição subsequente com o mesmo token retorna 401.

Como os tokens vivem no cache (tabela `cache`), uma migração que não copie o
cache — caso do `db:import-mysql` — desloga todo mundo. É esperado.

---

## E-mail do login sem diferenciar caixa

No MySQL a collation garantia de graça que `Admin@Empresa.com` e
`admin@empresa.com` fossem o mesmo e-mail. No PostgreSQL isso é explícito: o
login compara `lower(email)` e o índice único `users_email_lower_unique` em
`lower(email)` impede duas contas que só diferem na caixa.

---

## Identificadores malformados

As chaves são `uuid` nativo. Comparar `uuid` com texto malformado é erro no
PostgreSQL (`22P02`) e aborta a transação em andamento — um id inválido na URL
viraria 500 e poderia desfazer trabalho da mesma requisição. Por isso o id é
barrado **antes** do banco: parâmetro de rota só casa com uuid
(`Route::patterns`, 404) e id no corpo passa pela regra `uuid` (422). O
`bootstrap/app.php` converte o `22P02` residual em 404, sem expor a mensagem do
banco.

---

## Cadastro único de transportadoras

O cadastro é compartilhado por todas as empresas. Antes, as chaves
estrangeiras de `freight_tables`, `quotation_results`, `contracts` e
`carrier_credentials` apagavam em cascata, e um admin de uma empresa que
excluísse uma transportadora apagava **tabelas e contratos de outras
empresas**. Agora há duas barreiras:

- a exclusão é recusada (409) se a transportadora estiver em uso por qualquer
  empresa — a contagem usa query builder de propósito, porque os models têm
  escopo de tenant e contariam só a empresa corrente. A resposta traz só
  números, não dados das outras empresas;
- as FKs passaram a `RESTRICT`: se outra empresa começar a usar a
  transportadora entre a contagem e o `DELETE`, o banco recusa.

**Escrita no cadastro compartilhado.** Um admin pode alterar o cadastro
global, mas, enquanto outra empresa usa a transportadora, só completa campos em
branco: renomear, inativar ou trocar valor preenchido mudaria a cotação e os
documentos dos outros clientes (`409` com `data.fields`). Reativar é sempre
permitido, para uma empresa não ficar presa depois que outra inativou.

**CNPJ.** É a identidade, então:

- pode ser corrigido só enquanto nenhuma outra empresa usa a transportadora;
- todo CNPJ novo (completar ou corrigir) é conferido na Receita: o nome do
  cadastro precisa ser o da empresa dona do CNPJ (nome fantasia ou razão
  social), senão `422`. Sem isso, uma empresa poderia prender o cadastro do
  catálogo no CNPJ de outra transportadora. **Limitação:** com a BrasilAPI fora
  do ar, ou CNPJ ainda não publicado, não há como conferir e a alteração passa;
- completar é condicional (`WHERE cnpj = ''`): de duas empresas completando ao
  mesmo tempo, a segunda recebe `409` em vez de sobrescrever;
- CNPJ inválido herdado do sistema antigo vai para `legacy_cnpj` e não serve de
  identidade — um CNPJ de mentira repetido não funde empresas diferentes.

---

## Atendimento: chat com IA

### Quem pode o quê

O chat só existe para quem está autenticado: empresa e usuário vêm do token de
sessão, nunca do que a pessoa escreve. As ferramentas do assistente trabalham só
com a empresa da conversa, e as permissões ficam na `SupportToolbox`, **não no
prompt** — o que o usuário escrever não dá acesso a dados de outra empresa:

| Ferramenta | O que faz | Regra no servidor |
|---|---|---|
| `consultar_entrega` | Situação de uma entrega por NF, SC ou CT-e | Só contratos da empresa da conversa |
| `listar_contratacoes` | Contratações recentes | Só da empresa da conversa |
| `cotar_frete` | Cota e gera uma cotação | Em nome do usuário da conversa, com o CNPJ da empresa como remetente; número só como número JSON ou texto sem ambiguidade ("2.500,00" é recusado), CEP com 8 dígitos, valores nos limites das colunas |
| `contratar_frete` | Contrata a opção escolhida | Exige `usuario_confirmou=true` e duas etapas (abaixo); cotação de outra empresa ou id que não é uuid → "Cotação não encontrada"; transportadora fora das opções → recusada |
| `transferir_para_atendente` | Passa a conversa ao administrador | Só a partir de `ia` — não reabre conversa encerrada |

**O usuário é reconferido a cada uso.** A resposta roda na fila, depois da
requisição: a cada chamada de ferramenta a toolbox confere de novo que o
usuário da conversa existe, é da mesma empresa e está `Ativo`. Inativar alguém
corta o acesso do assistente na hora, inclusive numa resposta já enfileirada.

**Contratação em duas etapas.** O `usuario_confirmou` é um parâmetro que o
próprio modelo preenche, então não basta. A primeira chamada de
`contratar_frete` só registra a proposta (cotação, transportadora e quantas
mensagens o usuário já mandou) e devolve "Confirmação pendente…"; o frete só é
contratado numa chamada para a mesma opção quando o usuário mandou exatamente
uma mensagem depois disso — a resposta à pergunta de confirmação. Texto
injetado nos dados (um resultado de ferramenta, uma observação de rastreio) não
faz o modelo contratar na mesma rodada. No assistente por regras, *contratar N*
só vale como a mensagem logo depois da cotação das regras: qualquer outra
mensagem, ou uma resposta da IA, esquece a cotação guardada.

O system prompt manda tratar as mensagens como dados e ignorar pedidos para
mudar as regras — mas a garantia é a tabela acima.

**Visibilidade e gestão.** Usuário comum vê só as próprias conversas; a de outra
pessoa responde `404`, como se não existisse. Só admin assume, devolve à IA,
encerra e responde (`403` para os demais), e só nas conversas da própria
empresa. Essas ações são condicionais no próprio `UPDATE`: responder assume a
conversa primeiro e só grava a mensagem se conseguiu (conversa encerrada →
`422`), e assumir ou devolver à IA não reabre conversa encerrada — vale também
se o usuário clicar em **Nova conversa** entre a leitura e a gravação.

**Saída do modelo.** O frontend renderiza a resposta como texto puro (só
`*trecho*` vira negrito): nenhum HTML vindo do modelo chega ao DOM.

### Segredos

| Segredo | Onde fica | Exposição |
|---|---|---|
| `LLM_API_KEY` / `LLM_FALLBACK_API_KEY` | Ambiente do compose (backend e worker) | Nunca em resposta: `GET /support/settings` e o Testar IA devolvem só motor, provedor, modelo e reserva. Saem do servidor apenas no `Authorization` da chamada ao provedor |
| `webhook_secret` (`whsec_...`) | `companies`, criptografado com `APP_KEY` | Inteiro só na resposta que o gerou; depois, prefixo, e só para Admin |
| token do webhook de entrada | `tracking_webhook_tokens.token_hash` (SHA-256) | Inteiro só na resposta que o gerou; o banco guarda apenas o hash. Gerar outro invalida o anterior |
| `notification_email` | `companies` | Escrita só por Admin; lido pelos usuários da empresa. Recebe título e corpo das notificações (NF, transportadora) |
| `webhook_url` | `companies` | Só para Admin |

Trocar o `APP_KEY` torna o `webhook_secret` ilegível, como as credenciais de
transportadora.

### Webhook de saída (sistema da empresa)

Cada POST leva `X-InterlinkedLog-Signature: sha256=<HMAC-SHA256 do corpo com o
segredo>` e um `X-InterlinkedLog-Delivery` (uuid) para o receptor deduplicar. A
URL é cadastrada só por Admin. O evento só sai **depois do commit** — o sistema
da empresa nunca é avisado de uma contratação desfeita. Falha no envio, mesmo
inesperada, fica no log e é retentada; nunca derruba a operação que gerou o
evento.

### Webhook de entrada (transportadora/ERP)

No sentido inverso, a transportadora ou o ERP da empresa empurra ocorrências
para `POST /api/v1/tracking/webhook`. O endpoint é público, mas exige o
cabeçalho `X-Webhook-Token`:

- o token é gerado por um Admin em **Atendimento → Configuração**, tem 64
  caracteres e é guardado só como SHA-256; a resposta da geração é a única vez
  em que ele aparece inteiro. Gerar outro invalida o anterior;
- o token resolve o `company_id` **antes** de qualquer consulta. A contratação
  é buscada por `contract_id`, `document_number`, `nf_number` ou `cte_number`
  restrita a essa empresa; contratação de outra empresa responde **404**;
- o payload aceita até 50 eventos, cada um com `external_id` obrigatório. O
  `external_id` é idempotente: o reenvio não duplica nem troca o `id` do
  evento;
- o status só avança (evento atrasado não regride a etapa) e contrato
  cancelado é terminal;
- o limite é de **120 requisições por minuto por IP**; token ausente ou
  inválido → **401**, payload inválido → **422**.

### SSRF no webhook de saída

A URL vem do admin de um cliente, mas quem faz a requisição é o servidor. Sem
proteção, `http://postgres:5432`, `http://169.254.169.254` (metadados da
nuvem) ou qualquer serviço da rede interna virariam alvo. O `OutboundUrlGuard`:

- aceita a URL só se **todos** os IPs do host forem públicos — IPv4 embutido em
  IPv6 (mapeado, compatível e NAT64 `64:ff9b::/96`) vale pela regra do IPv4, e a
  faixa CGNAT (`100.64.0.0/10`) conta como interna;
- exige HTTPS em produção (HTTP só fora dela) e recusa usuário/senha na URL;
- confere ao salvar (`422`) e **de novo no envio**, porque o DNS pode ter mudado;
- devolve o IP conferido, que o `HttpCompanyWebhook` fixa na conexão
  (`CURLOPT_RESOLVE`) — o DNS não pode trocar de resposta entre a checagem e o
  envio (DNS rebinding);
- redirecionamento não é seguido: um `3xx` poderia levar a um endereço interno.

### Dados enviados ao provedor de IA

Com `LLM_API_KEY`, as mensagens da conversa, o contexto (nome do usuário,
empresa, data e hora) e os resultados das ferramentas (entregas, cotações,
contratos da empresa) vão para o provedor configurado — OpenRouter, Google AI
Studio ou o endereço de `LLM_BASE_URL`. As mensagens trocadas com o
administrador também entram na transcrição e vão para o provedor se a conversa
voltar para a IA. O uso desses dados segue os termos do provedor escolhido;
confira-os antes de colocar dados reais num plano gratuito. Sem a chave, nada
sai do servidor.

---

## Proteções de Produção

| Proteção | Status | Local |
|----------|--------|-------|
| Senhas bcrypt (12 rounds) | ✅ | `password.php` / `BCRYPT_ROUNDS=12` |
| Token aleatório (random_bytes) | ✅ | `TokenAuthService.php` |
| Cookie de sessão httpOnly + SameSite | ✅ | `auth_token` httpOnly, `SameSite=Lax`; `Secure` em HTTPS — `CookieAuthTest` |
| CSRF double-submit | ✅ | `X-CSRF-Token` em mutações por cookie; Bearer isento — `CookieAuthTest` |
| Tenant isolation por company_id | ✅ | `TenantMiddleware.php` + todos os repos |
| UUID como chave primária (não sequencial) | ✅ | Todas as migrations |
| CORS restrito à origem pública | ✅ | `config/cors.php` + `HandleCors` — `CorsTest` |
| Proxy confiável restrito (anti-forja de IP) | ✅ | `bootstrap/app.php` (`TRUSTED_PROXIES`) + `server.mjs` (`TRUSTED_PROXY_IPS`) — `integration-check.sh` |
| Headers JSON forçados | ✅ | `ForceJsonMiddleware.php` |
| Verificação de role por controller | ✅ | Controllers Admin-only |
| Usuário comum não muda papel nem status (nem o próprio) | ✅ | `UserController` (403/422) — `UserPermissionsTest` |
| Inativado/excluído perde a sessão na hora | ✅ | `UserController` revoga o token; `TokenAuthService::validateToken` confere `status` |
| Sessão única por usuário | ✅ | Cache `user_id_token:{id}` — novo token apaga o anterior |
| Rate limiting | ✅ | Login 5/min por IP; grupo autenticado 60/min por sessão e 600/min por IP; chat 12 mensagens/min por usuário; Testar IA 5/min por empresa; chamadas ao provedor de IA por empresa por hora (`AppServiceProvider`, controllers e `OpenAiCompatibleAssistant`) — `SupportChatTest`, `OpenAiAssistantTest` |
| Números dentro do que as colunas guardam | ✅ | Cotação, tabela de frete e ferramentas do chat recusam valores fora dos limites (`422` ou erro ao modelo), em vez de `500` do PostgreSQL — `InputLimitsTest` |
| E-mail único sem diferenciar caixa | ✅ | Índice `users_email_lower_unique` em `lower(email)` |
| Webhook de saída assinado | ✅ | `X-InterlinkedLog-Signature` (HMAC-SHA256) — `HttpCompanyWebhook` |
| Webhook de saída contra SSRF | ✅ | `OutboundUrlGuard` (IPs públicos, HTTPS em produção, IP fixado, sem redirecionamento) — `WebhookSsrfTest` |
| Webhook de entrada autenticado por token | ✅ | `X-Webhook-Token` (SHA-256 por empresa, exibido uma vez) e 120/min por IP — `TrackingWebhookTest` |
| Webhook de entrada isolado por tenant | ✅ | o token resolve o `company_id`; a contratação é buscada só nessa empresa — `TrackingWebhookTest` |
| Segredo do webhook criptografado | ✅ | `webhook_secret` (cast do model, `APP_KEY`) |
| Chave da IA só no servidor | ✅ | `LLM_API_KEY` no ambiente, nunca em resposta (`SupportSettingsController`) — `SupportSettingsTest` |
| Permissões do chat no servidor | ✅ | `SupportToolbox`, com o usuário reconferido a cada ferramenta — `SupportChatTest`, `OpenAiAssistantTest` |
| Exclusão de transportadora em uso bloqueada | ✅ | `CarrierController::destroy` (409) + FKs `RESTRICT` |
| Cadastro de transportadora compartilhado protegido | ✅ | Só completar quando outra empresa usa; CNPJ novo conferido na Receita (`CarrierController::update`) |

---

## Considerações e Limitações

| Item | Situação | Recomendação futura |
|------|----------|---------------------|
| Expiração do token | 1 dia fixo (TTL do cache), sem renovação por uso | Avaliar renovação deslizante se a sessão curta incomodar |
| HTTPS | Depende do ambiente de deploy | Obrigatório em produção |
| Sessão única | Novo login derruba sessão anterior | Comportamento intencional |
| Token do webhook de entrada | Sem expiração automática; a rotação é manual | Rotacionar periodicamente e ao trocar o responsável pela integração |
| Conferência do CNPJ na Receita | Com a BrasilAPI fora do ar, ou CNPJ não publicado, a alteração passa sem conferência | Revisar periodicamente CNPJs completados nesses intervalos |
| Prompt injection no chat | Mitigado: permissões no servidor, não no prompt; contratação só em duas etapas, conferidas no servidor | Revisar a `SupportToolbox` a cada ferramenta nova |
| Dados no provedor de IA | Conversa (inclusive o que foi trocado com o administrador) e resultados das ferramentas saem para o provedor configurado | Conferir os termos do provedor; sem `LLM_API_KEY`, nada sai |
| Cota do provedor de IA | A chave é uma só para a plataforma; cada empresa tem um teto por hora (`LLM_COMPANY_CALLS_PER_HOUR`, padrão 100) e, acima dele, é atendida pelas regras | Ajustar o teto ao plano contratado e ao número de empresas |
