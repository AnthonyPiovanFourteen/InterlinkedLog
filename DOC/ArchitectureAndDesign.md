# 01 — Arquitetura do Sistema

## Visão unificada do sistema

Diagrama que consolida os três níveis do C4 num só lugar: atores externos, o
**servidor de desenvolvimento** (Backend Laravel + Frontend TanStack Start) e o banco **PostgreSQL 18** — com o
Backend "aberto" mostrando as camadas da arquitetura hexagonal por dentro. As setas
internas representam a **direção da dependência** (tudo aponta para o Domain).

```mermaid
flowchart TB
    usuario["Usuário"]
    admin["Admin"]

    subgraph server["Servidor (dev ou Docker)"]
        frontend["Frontend SSR<br/><i>React 19 + TanStack Start · :3000</i>"]

        subgraph backend["Backend API — Laravel 11 · :8000"]
            direction TB
            http["HTTP Layer<br/>Controllers · Middleware"]
            application["Application<br/><i>Use Cases</i>"]
            domain["Domain — núcleo<br/><i>Entities · Repository Ports · Service Ports</i>"]
            infrastructure["Infrastructure<br/><i>Eloquent Repos · Services</i>"]

            http -->|"Chama"| application
            application -->|"Depende de"| domain
            infrastructure -. "Implementa" .-> domain
        end

        postgres[("PostgreSQL 18<br/>docker compose · 127.0.0.1:5432")]
    end

    usuario -->|"HTTP :3000"| frontend
    admin -->|"HTTP :3000"| frontend
    frontend -. "fetch /api/v1/* via Vite proxy" .-> backend
    infrastructure -->|"Eloquent ORM (PDO pgsql)"| postgres

    classDef person fill:#0b3d91,stroke:#072a66,color:#fff;
    classDef app fill:#1168bd,stroke:#0b3d91,color:#fff;
    classDef core fill:#0b3d91,stroke:#072a66,color:#fff;
    classDef db fill:#2f6f4f,stroke:#1d4731,color:#fff;
    class usuario,admin person;
    class frontend,http app;
    class domain core;
    class postgres db;
```

---

## C4 Model — Nível 1: System Context

```mermaid
flowchart TB
    usuario["Usuário<br/><i>Operador de logística</i>"]
    admin["Admin<br/><i>Gestão de transportadoras e usuários</i>"]

    interlinked(["InterlinkedLog<br/><i>Plataforma SaaS de cotação e contratação de fretes</i>"])

    postgres[("PostgreSQL 18<br/><i>Cotações, contratos, rastreamento, auditoria, atendimento</i>")]
    llm["Provedor de IA<br/><i>OpenRouter ou Google AI Studio<br/>(API no formato da OpenAI)</i>"]
    erp["ERP/CRM da empresa<br/><i>empresas com sistema próprio</i>"]
    transportadora["Transportadora/ERP<br/><i>webhook de entrada de rastreio</i>"]
    brasilapi["BrasilAPI<br/><i>dados públicos de CNPJ</i>"]

    usuario -->|"Cotações, contratos, rastreamento, chat"| interlinked
    admin -->|"Transportadoras, tabelas, usuários, auditoria, conversas"| interlinked
    interlinked -->|"Chat com function calling (opcional)"| llm
    interlinked -->|"Webhook assinado: contrato, rastreio"| erp
    transportadora -->|"Eventos de rastreio (X-Webhook-Token)"| interlinked
    interlinked -->|"Consulta de CNPJ"| brasilapi
    interlinked -->|"Leitura e escrita"| postgres

    classDef person fill:#0b3d91,stroke:#072a66,color:#fff;
    classDef system fill:#1168bd,stroke:#0b3d91,color:#fff;
    classDef ext fill:#2f6f4f,stroke:#1d4731,color:#fff;
    class usuario,admin person;
    class interlinked system;
    class postgres,llm,erp,transportadora,brasilapi ext;
```

> APIs das transportadoras e ViaCEP ficam fora do diagrama para não poluí-lo;
> estão no Nível 3 (Gateways e Services).

---

## C4 Model — Nível 2: Containers

```mermaid
flowchart TB
    usuario["Usuário"]

    subgraph server["Servidor"]
        direction TB
        frontend["Frontend SSR<br/><i>React 19 + TanStack Start · :3000</i>"]
        backend["Backend API<br/><i>Laravel 11 + nginx/php-fpm · :8000</i>"]
        worker["Worker<br/><i>php artisan queue:work</i>"]
        postgres[("PostgreSQL 18<br/><i>banco de dados + fila + cache</i>")]
    end

    usuario -->|"HTTP :3000"| frontend
    frontend -->|"fetch /api/v1/* (proxy)"| backend
    backend -->|"Eloquent ORM (PDO pgsql)"| postgres
    worker -->|"Jobs: APIs, rastreio, IA, webhooks"| postgres

    classDef person fill:#0b3d91,stroke:#072a66,color:#fff;
    classDef app fill:#1168bd,stroke:#0b3d91,color:#fff;
    classDef db fill:#2f6f4f,stroke:#1d4731,color:#fff;
    class usuario person;
    class frontend,backend,worker app;
    class postgres db;
```

---

## C4 Model — Nível 3: Componentes (Arquitetura Hexagonal)

> As setas representam a **direção da dependência**. O Domain não depende de nenhuma
> outra camada; Infrastructure e HTTP dependem do Domain.

```mermaid
flowchart TB
    subgraph http["HTTP Layer"]
        controllers["Controllers<br/>Auth · User · Company · Carrier · CarrierCredential · FreightTable<br/>Quotation · Contract · Tracking · Report · AuditLog · SystemLog<br/>Support · SupportSettings"]
        middleware["Middleware<br/><i>TokenAuth · Tenant · ForceJson</i>"]
    end

    subgraph application["Application Layer"]
        usecases["Use Cases<br/><i>LoginUserUseCase · CreateQuotationUseCase · CreateContractUseCase<br/>SendChatMessageUseCase</i>"]
    end

    subgraph domain["Domain Layer — núcleo"]
        entities["Entities (DTOs readonly)<br/><i>User · Company · Carrier · FreightTable · Quotation · Contract<br/>TrackingEvent · CarrierCredential · CarrierQuote · QuotationGatewayAttempt<br/>Cnpj · SupportConversation · SupportMessage · SupportReply · SupportSettings</i>"]
        repos["Repository Ports<br/><i>UserRepository · CarrierRepository · QuotationRepository<br/>CarrierCredentialRepository · QuotationGatewayAttemptRepository<br/>SupportConversationRepository · SupportSettingsRepository · ...</i>"]
        services["Service Ports<br/><i>AuthService · QuotationEngineService · CepLookupService · CnpjLookupService<br/>CarrierGateway · TrackingGateway · TenantContext<br/>TransactionManager · FreightBenchmarkService<br/>SupportAssistant · AssistantDiagnostics · CompanyWebhook</i>"]
    end

    subgraph infrastructure["Infrastructure Layer"]
        eloquent["Eloquent Repositories<br/><i>EloquentUserRepository · EloquentCarrierRepository · ...</i>"]
        impl["Services<br/><i>TokenAuthService · QuotationEngine · ViaCepLookupService<br/>BrasilApiCnpjLookupService · DatabaseTransactionManager · ContractFreightBenchmark</i>"]
        gateways["Gateways — um adaptador por transportadora<br/><i>Braspress · Jadlog · Jamef · Loggi · Rodonaves<br/>JadlogTracking</i>"]
        support["Support — chat com IA<br/><i>OpenAiCompatibleAssistant · OpenAiCompatibleClient<br/>RuleBasedSupportAssistant · SupportToolbox · LlmDiagnostics</i>"]
        integrations["Integrations<br/><i>HttpCompanyWebhook · CompanyEventPublisher · OutboundUrlGuard</i>"]
        persistence["Persistence<br/><i>TextMatch · CarrierRegistryConsolidator · MySqlImporter</i>"]
        tenancy["Tenancy<br/><i>RuntimeTenantContext · TenantScope</i>"]
    end

    subgraph jobs["Jobs — fora da requisição"]
        queue["QuoteCarrierJob · SyncContractTrackingJob<br/>AnswerChatMessageJob · DeliverCompanyWebhookJob"]
    end

    http -->|"Chama"| application
    application -->|"Depende de"| domain
    infrastructure -. "Implementa" .-> domain
    jobs -->|"Usa as portas"| domain
    gateways -->|"Traduzem para"| entities

    classDef core fill:#0b3d91,stroke:#072a66,color:#fff;
    classDef layer fill:#e8eef7,stroke:#0b3d91,color:#13243a;
    class domain core;
    class http,application,infrastructure,jobs layer;
```

### Regra de dependência

| Camada | Pode importar | NÃO pode importar |
|--------|---------------|-------------------|
| **Domain** | stdlib PHP, `Domain/*` | `Application`, `Infrastructure`, `Http` |
| **Application** | `Domain/*` | `Infrastructure`, `Http` |
| **Infrastructure** | `Domain/*`, `Application/*`, Eloquent, frameworks | — |
| **Http (Controllers)** | `Application/*`, `Domain/*`, Laravel | `App\\Models\\*` direto |
| **Jobs** | `Domain/*`, Laravel | acesso a Eloquent fora das portas |

Além disso, a fachada `DB` só pode ser usada em `Infrastructure` — quem define a
fronteira de transação é a aplicação, através da porta `TransactionManager`, mas
quem a executa é a infraestrutura.

**Estas regras são verificadas automaticamente** pelo PHPat (`phpstan.arch.neon`)
e por testes que inspecionam o schema, em `tests/Feature/ArchitectureTest.php` —
incluindo a de tenancy: todo model com coluna `company_id` deve usar o trait
`TenantScoped`.

---

## Fluxo de uma cotação (`POST /api/v1/quotations`)

A cotação tem duas metades: o que responde na hora e o que chega depois.

```
SÍNCRONO — dentro da requisição
 1. Frontend faz POST /api/v1/quotations (Authorization: Bearer {token})
 2. O servidor SSR do frontend faz proxy de /api/* para o nginx do backend
 3. TokenAuthMiddleware valida o token e alimenta o TenantContext
 4. TenantMiddleware confirma que há company_id no contexto
 5. QuotationController::store() valida a entrada e chama o
      CreateQuotationUseCase (o mesmo que o atendimento com IA usa)
 6. CepLookupService resolve os CEPs (mapa local, senão ViaCEP com cache)
 7. QuotationEngine::process() cota nas TABELAS locais do tenant:
      rota casada → faixa de peso → frete + taxas → ranking
      (a rota é buscada por TextMatch, sem acento nem caixa, e depois
      validada em PHP — que ainda diferencia acento)
 8. Persiste a cotação e os resultados de tabela
 9. Para cada credencial ativa: grava tentativa 'pendente' e despacha
      QuoteCarrierJob (companyId no payload — o worker não tem request HTTP)
10. Responde imediatamente com os resultados de tabela

ASSÍNCRONO — um job por transportadora, no worker
11. QuoteCarrierJob entra com TenantContext::runAs(companyId)
12. CarrierGateway do adaptador consulta a API da transportadora
13. Resultado normalizado em CarrierQuote vira mais uma linha de
      quotation_results, marcada com source='api'
14. A tentativa passa a 'cotada', 'nao_atende', 'indisponivel' ou 'erro'

LEITURA — enquanto os resultados chegam
15. GET /quotations/{id} devolve results (reordenados a cada leitura),
      carriers.pending, carriers.attempts e o benchmark histórico
```

**Por que assíncrono:** as tabelas são consulta em banco e respondem em
milissegundos; a Rodonaves sozinha faz quatro chamadas HTTP em três hosts. Um
job por transportadora isola a lentidão e a falha — uma API fora do ar não
atrasa nem derruba as demais.

---

## Isolamento de tenant

O escopo é aplicado por `TenantScope` nos models com `company_id`, lendo o tenant
ativo do `TenantContext` — uma porta de domínio com implementação de processo.

Quem define o tenant é explícito: o `TokenAuthMiddleware` em HTTP, e o job na
fila via `runAs()`. Antes o escopo lia do binding de request e ficava **inerte
fora de HTTP**, o que tornava o worker cego para a separação entre empresas.

Três consultas ignoram o escopo deliberadamente, porque são **anteriores** ao
estabelecimento do tenant: `findByEmail` (login), `findByToken` e `setToken`.

O chat não abre exceção: a mensagem chega numa requisição autenticada (empresa e
usuário vêm do token), e o `company_id` vai no payload do
`AnswerChatMessageJob`, que entra com `TenantContext::runAs()`. A
`support_ai_turns` não tem `company_id` nem escopo — só é lida a partir da
conversa, que já é do tenant.

O webhook de entrada é o caso simétrico: a rota é pública, mas o
`X-Webhook-Token` é resolvido para a empresa **antes** de qualquer consulta e a
contratação é buscada restrita a esse `company_id`. A gravação do evento e da
notificação roda em `TenantContext::runAs()`, como no worker.

---

## Cadastro único de transportadoras

`carriers` é global: uma linha por empresa transportadora, compartilhada por
todos os tenants. Tabela de frete e credencial continuam privadas.

| Regra | Onde |
|---|---|
| Identidade = raiz do CNPJ **válido** (8 primeiros caracteres); matriz e filiais são a mesma | `carriers_cnpj_root_unique` em `substr(cnpj, 1, 10)` (máscara canônica) |
| Sem CNPJ, vale o nome normalizado | `Carrier::nameKey()` + `carriers_name_key_without_cnpj_unique` |
| CNPJ com dígito verificador, numérico ou alfanumérico (IN RFB 2.229/2024); inválido herdado vai para `legacy_cnpj` e não é identidade | `Domain/Entities/Cnpj.php`, `CarrierRegistryConsolidator` |
| Duplicata → 409 com o cadastro existente, inclusive o item do catálogo sem CNPJ contido no nome informado; corrida no cadastro → 409 (índice único) | `CarrierController`, `CarrierRepository::findDuplicate()` / `findIncompleteMatch()` |
| CNPJ novo (completar ou corrigir) conferido na Receita: nome diferente → 422 com `data.receita`; Receita sem resposta → passa | `CarrierController::update()` + `CnpjLookupService` |
| Completar CNPJ é condicional (`WHERE cnpj = ''`) — corrida → 409 | `CarrierRepository::claimCnpj()` |
| Usada por outra empresa → só completar campos vazios; alterar preenchido → 409 com `data.fields`; reativar sempre pode | `CarrierRepository::usageByOtherCompanies()` |
| Em uso (qualquer empresa) → não exclui, 409 com `usage` | `CarrierRepository::usage()` com query builder — os models têm escopo de tenant e contariam só a empresa corrente — e FKs `RESTRICT` no banco para a corrida |

O `CarrierRegistryConsolidator` unifica duplicatas: tira da identidade o CNPJ
inválido (que vai para `legacy_cnpj`), mantém o cadastro com CNPJ (depois o mais
antigo), completa campos vazios e reponta `freight_tables`,
`quotation_results`, `contracts` e `carrier_credentials`. É usado pela
migration do cadastro único e pelo `db:import-mysql`. Conflito que ele não sabe
resolver (mesma empresa com tabelas de mesma vigência nos dois cadastros)
aborta com mensagem — a decisão fica com uma pessoa.

Por que "só completar" quando outra empresa usa: o cadastro é de todos, e
renomear ou inativar mudaria a cotação e os documentos dos outros clientes. Por
que conferir na Receita: sem isso, uma empresa poderia prender o cadastro do
catálogo ("Braspress", sem CNPJ) no CNPJ de outra transportadora, por engano ou
de propósito.

---

## Atendimento: chat com IA dentro da plataforma

> **Decisão: atendimento por chat com IA dentro da plataforma em vez de
> WhatsApp.** O primeiro desenho atendia pelo WhatsApp (Cloud API da Meta).
> Trocamos por um chat dentro do InterlinkedLog: ele sabe quem é o usuário
> autenticado e de qual empresa, então responde com os dados daquela empresa e
> com as permissões daquele usuário, sem identificar pessoas pelo telefone; não
> depende de aprovação da Meta, de número de WhatsApp Business nem de mensagem
> paga; funciona com provedores gratuitos no formato da OpenAI (OpenRouter,
> Google AI Studio) e, sem chave, responde por regras. Com o chat integrado com
> IA dentro da plataforma obtivemos melhor performance e precisão nas
> respostas. As empresas médias, com sistema próprio, continuam com a
> integração sistêmica por webhook (abaixo).

```
ENTRADA — na requisição
 1. POST /support/chat (usuário logado: empresa e usuário vêm do token)
 2. Até 12 mensagens/min por usuário — no controller, porque o throttle roda
      antes do auth.token e ainda não conhece o usuário
 3. SendChatMessageUseCase, sob uma trava por usuário (Cache::lock):
      acha a conversa aberta dele (uma por usuário); se está com a IA e
      parada há mais de 24h, encerra e abre outra; registra a mensagem — com
      a IA, marcada needs_reply; com o administrador, também na transcrição —,
      recalcula awaiting_reply e, se a conversa está com a IA, enfileira
      AnswerChatMessageJob(companyId, conversationId, messageId)
 4. Responde 201 com a conversa; a tela consulta a cada 2,5 s enquanto
      espera a resposta (a cada 5 s quando está com o administrador)

RESPOSTA — no worker
 5. Cache::lock por conversa: uma resposta por vez, transcrição em ordem.
      Espera 30 s; ocupada, o job volta para a fila (15 s) — na fila
      síncrona, responde pedindo para o usuário reenviar a mensagem, e a
      conversa segue com a IA
 6. Mensagem já tratada (needs_reply false: o job rodou de novo depois de
      responder) → não responde outra vez. Conversa saiu de "ia" enquanto
      esperava → não responde
 7. SupportAssistant responde usando a SupportToolbox:
      OpenAiCompatibleAssistant com LLM_API_KEY, senão RuleBasedSupportAssistant.
      Devolve um SupportReply com o texto, a troca com o modelo (transcript)
      e se alguma ferramenta criou algo (acted)
 8. Administrador assumiu ou encerrou durante a geração → a resposta é
      descartada (a transferência feita pela própria resposta conta como
      dela), a não ser que acted: cotação ou contratação feita chega mesmo
      assim, como registro do que foi feito
 9. completeReply, numa transação: trava a linha da mensagem do usuário,
      grava a resposta e a transcrição e limpa needs_reply. Resposta
      descartada não entra na transcrição (só a mensagem do usuário)
10. refreshAwaiting: awaiting_reply = status 'ia' e alguma mensagem com
      needs_reply, num único UPDATE
```

O job tem `tries` 5 (só para a espera da trava) e `maxExceptions` 1 — repetir
depois de uma exceção poderia responder (ou contratar) duas vezes —, timeout de
180 s com `failOnTimeout` (exige `pcntl` no worker). Exceção do assistente: a
conversa passa para o administrador com um aviso ao usuário. Falha definitiva
(`failed()`): se a mensagem ainda esperava resposta, o usuário recebe um aviso e
a conversa vai para o administrador.

A espera da resposta é da **mensagem** (`support_messages.needs_reply`), não da
conversa. `awaiting_reply` é derivado dela num único `UPDATE` — calcular antes e
gravar depois deixaria uma resposta que termina junto com uma mensagem nova
apagar o "digitando…" dela —, e o `completeReply` fecha a espera com a linha da
mensagem travada. Consequências: um job repetido (worker morto depois de
responder) não responde duas vezes, e respostas que terminam fora de ordem não
deixam o "digitando…" ligado para sempre. Status é sempre mudado de forma
pontual e condicional (`changeStatus` com o status de origem esperado), nunca
regravando a linha a partir de uma leitura antiga. As ações do administrador
também: responder assume primeiro (`humano` só a partir de `ia` ou `humano`) e
só grava a mensagem se conseguiu, senão `422` "Conversa encerrada"; o `PATCH`
para `ia` ou `humano` só vale a partir de `ia` ou `humano`, e encerrar vale
sempre. Isso cobre o usuário clicando em **Nova conversa** entre a leitura e a
gravação.

**Ferramentas e permissões.** A `SupportToolbox` é a mesma para a IA e para as
regras: `consultar_entrega`, `listar_contratacoes`, `cotar_frete`,
`contratar_frete` (exige `usuario_confirmou=true`) e
`transferir_para_atendente`. As permissões ficam **no servidor**, não no prompt:
toda ferramenta trabalha só com a empresa da conversa (o `company_id` vem do
token de quem abriu o chat, não do que ele escreve), e a cada chamada a toolbox
reconfere que o usuário da conversa existe, é da mesma empresa e está ativo —
a resposta roda na fila, depois da requisição, e inativar alguém corta o acesso
do assistente na hora. A cotação usa o `CreateQuotationUseCase`; a
contratação, o `CreateContractUseCase`.

**Contratação em duas etapas, conferida no servidor.** Pela IA, a primeira
chamada de `contratar_frete` (com `usuario_confirmou=true`) só registra a
proposta — cotação, transportadora e quantas mensagens o usuário já mandou — e
devolve "Confirmação pendente…" ao modelo, que pergunta ao usuário. O frete só é
contratado numa chamada para a **mesma opção** quando o usuário mandou
**exatamente uma** mensagem depois disso (a resposta à pergunta): texto
injetado nos dados não faz o modelo contratar na mesma rodada. Nas regras,
*contratar N* passa pelo `contractConfirmedByUser` e só vale como a mensagem
logo depois da cotação das regras: qualquer outra mensagem esquece a cotação
guardada, e uma resposta da IA também (`forgetPendingQuote`) — *contratar 1*
depois de uma falha do provedor não contrata uma cotação antiga. Sem
confirmação, cotação de outra empresa ou transportadora fora das opções → erro
claro ao modelo; id inventado que não é uuid ("1", "a mais barata") volta
"Cotação não encontrada" sem nem chegar ao banco (no PostgreSQL seria erro de
SQL).

**Entradas vindas do modelo.** Número só como número JSON ou texto sem
ambiguidade (`^\d+([.,]\d{1,2})?$`): "2.500,00" ou "1.200" são recusados com
mensagem clara — antes, `(float)` os lia como 2,5 e 1,2. CEP é normalizado para
8 dígitos (senão, recusado). Peso, valor e volumes respeitam os limites das
colunas (`Quotation::MAX_*`), como na tela de cotação. O resultado de
`cotar_frete` repete `peso_kg`, `valor_mercadoria` e `volumes`, para o modelo e
o usuário conferirem antes de contratar. As regras leem peso no formato
brasileiro ("1.200 kg" = 1200) e mostram peso e valor na resposta da cotação.

**Assistente com IA.** O `OpenAiCompatibleClient` fala `/chat/completions` com
`tools` (function calling) — o formato que OpenRouter, Google AI Studio e vários
outros aceitam; trocar de provedor é trocar variável de ambiente
(`LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`), não código. Decisões do
`OpenAiCompatibleAssistant`:

- loop de function calling, no máximo **6 chamadas ao modelo por mensagem**;
- **prazo de 140 s por resposta** (`DEADLINE_SECONDS`), abaixo do teto do job e
  da trava da conversa (180 s): cada chamada recebe só o que sobra (e no máximo
  `LLM_TIMEOUT`, 60 s); com menos de 15 s, outra chamada não começa;
- `429`, `502` e `503` do provedor (os planos gratuitos limitam por minuto) →
  até 2 novas tentativas curtas, se couberem no prazo;
- **teto por empresa:** no máximo `LLM_COMPANY_CALLS_PER_HOUR` chamadas ao
  provedor por empresa por hora (padrão 100). A chave é uma só para a
  plataforma — sem o teto, uma empresa esgotaria a cota gratuita (ou o
  orçamento pago) de todas. Acima dele, conta como falha do provedor: aquela
  empresa é atendida pelas regras;
- parâmetros por provedor: com `gemini`, sem `temperature` (o Google recomenda
  manter a padrão, 1.0, nos Gemini 3 — abaixo disso podem entrar em loop),
  `reasoning_effort: "low"` e o dobro de `max_tokens`, porque o raciocínio não
  dá para desligar; os demais recebem `temperature: 0.2`, para respostas mais
  estáveis no uso de ferramentas;
- system prompt fixo; o que muda (usuário, empresa, data e hora) vai na
  mensagem do usuário;
- a transcrição (`support_ai_turns`) é guardada inteira, como foi trocada, e só
  cresce. Ao modelo vão só as últimas 40 entradas, em no máximo ~24.000
  caracteres, sempre a partir de uma mensagem do usuário — cortar no meio de
  uma troca deixaria resposta de ferramenta sem a chamada dela;
- **o assistente não grava a transcrição**: devolve a troca no `SupportReply`
  (`transcript`, `acted`) e o job a grava junto com a mensagem, só se a
  resposta for entregue. Resposta descartada não entra (ninguém a viu); a
  mensagem do usuário entra, para a IA saber o que foi pedido;
- mensagens trocadas com o administrador também entram: as do usuário enviadas
  em `humano` (com o prefixo "(mensagem enviada ao administrador)") e as
  respostas do administrador, como `assistant` ("(resposta do administrador da
  empresa)") — se a conversa voltar para a IA, ela tem o contexto. Antes do
  envio, mensagens de texto seguidas do mesmo papel são juntadas numa só: há
  provedores que exigem usuário e modelo alternados;
- a mensagem do assistente é guardada e reenviada sem alteração: Gemini e
  OpenRouter carregam nela campos próprios (a assinatura do raciocínio do
  Gemini em `extra_content`, os `reasoning_details` do OpenRouter). Esses campos
  só vão para o provedor de origem (`extra_content` só para `gemini`,
  `reasoning_details` só para `openrouter`, nenhum para `custom`): trocar de
  provedor no meio de uma conversa não envia campos desconhecidos. Chamada de
  ferramenta com id vazio, que o Gemini pode devolver, ganha um id gerado;
- antes de gravar, a troca é **selada**: chamada de ferramenta sem resposta
  (resposta cortada, prazo, limite de passos) ganha uma resposta de erro, senão
  o provedor recusaria o histórico na mensagem seguinte. Ferramentas pedidas
  numa resposta cortada por `length` não rodam;
- falha do provedor **antes** de qualquer ferramenta: responde o assistente por
  regras naquela mensagem (a resposta entra na transcrição como texto, para a
  IA ter o contexto quando voltar). **Depois** de uma ferramenta (cotação
  criada, frete contratado...), as regras não saberiam o que já foi feito: a
  conversa vai para o administrador, com os passos registrados. Prazo ou limite
  de passos estourado: o mesmo;
- `finish_reason: content_filter` → a conversa vai para o administrador;
- argumentos inválidos e ferramenta desconhecida voltam ao modelo como erro;
  erro inesperado numa ferramenta vira erro genérico, sem detalhe interno (o
  detalhe vai para o log), e a troca segue registrada.

O **Testar IA** da configuração (`LlmDiagnostics`) faz uma chamada curta com as
mesmas 5 ferramentas: só passa se o provedor e o modelo aceitam o que o chat
envia de fato.

**Integração sistêmica.** `CompanyEventPublisher` está ligado aos models
(`Contract::created`, `TrackingEvent::created`), então cobre contratação pela
tela, pela API e pelo chat, e rastreio manual ou do sincronismo, sem repetir a
chamada em cada caminho. Com URL configurada, despacha `DeliverCompanyWebhookJob`
**depois do commit** — contratação desfeita não é avisada. O job tenta 3 vezes
(nova tentativa em 10 s e 60 s), e recusa, falta de conexão ou falha
inesperada no envio não vira exceção — fica no log e o job se devolve à fila.
Com fila síncrona, uma exceção ali derrubaria a operação que gerou o evento.

**SSRF.** A URL do webhook vem do admin de um cliente, mas quem faz a chamada é
o servidor — sem proteção, `http://postgres:5432` ou o endereço de metadados da
nuvem virariam alvo. O `OutboundUrlGuard` só aceita a URL se **todos** os IPs do
host forem públicos (IPv4 embutido em IPv6, inclusive NAT64, e CGNAT contam
como internos), com HTTPS em produção e sem usuário/senha. Confere ao salvar
(`422`) e de novo no envio, porque o DNS pode mudar; o `HttpCompanyWebhook`
fixa na conexão o IP conferido (`CURLOPT_RESOLVE`), para o DNS não trocar de
resposta entre a checagem e o envio, e não segue redirecionamento.

---

## PostgreSQL: o que deixou de ser implícito

| No MySQL | No PostgreSQL |
|---|---|
| Collation `utf8mb4_unicode_ci` ignorava acento e caixa | `unaccent` + `immutable_unaccent(text)`; `TextMatch::equals`/`contains` nos repositórios; índice funcional da rota |
| Índice único de e-mail ignorava caixa | `users_email_lower_unique` em `lower(email)`; login compara `lower(email)` |
| UUID era texto | `uuid` nativo: parâmetro de rota malformado → 404 (`Route::patterns`), id no corpo → 422 (regra `uuid`), `22P02` residual → 404 (`bootstrap/app.php`) |
| Boolean era `tinyint` | `boolean` de verdade (o `db:import-mysql` converte) |

---

## Estrutura de diretórios

```
InterlinkedLog/
├── backend/                         # Laravel 11 (PHP)
│   ├── app/
│   │   ├── Application/
│   │   │   └── UseCases/            # Auth, Quotation (CreateQuotation), Contract,
│   │   │                            # Support (SendChatMessage)
│   │   ├── Console/Commands/        # app:seed, app:create-admin, tracking:sync, db:import-mysql
│   │   ├── Domain/
│   │   │   ├── Entities/            # DTOs imutáveis (readonly) + Cnpj
│   │   │   ├── Repositories/        # Interfaces de repositório (Ports)
│   │   │   └── Services/            # Interfaces de serviço (Ports)
│   │   ├── Http/
│   │   │   ├── Controllers/Api/     # REST controllers (inclui Support, SupportSettings)
│   │   │   └── Middleware/          # TokenAuth, Tenant, ForceJson
│   │   ├── Infrastructure/
│   │   │   ├── Repositories/Eloquent/ # Implementações Eloquent
│   │   │   ├── Services/            # TokenAuthService, QuotationEngine, ViaCep, BrasilApiCnpj...
│   │   │   ├── Gateways/            # Adaptadores das transportadoras
│   │   │   ├── Persistence/         # TextMatch, CarrierRegistryConsolidator, MySqlImporter
│   │   │   ├── Support/             # OpenAiCompatibleAssistant/Client, RuleBasedSupportAssistant,
│   │   │   │                        # SupportToolbox, LlmDiagnostics
│   │   │   └── Integrations/        # HttpCompanyWebhook, CompanyEventPublisher, OutboundUrlGuard
│   │   ├── Jobs/                    # QuoteCarrier, SyncContractTracking, AnswerChatMessage,
│   │   │                            # DeliverCompanyWebhook
│   │   ├── Models/                  # Eloquent Models (ORM)
│   │   └── Providers/
│   ├── database/
│   │   ├── migrations/              # Schema completo (PostgreSQL)
│   │   └── seeders/                 # Catálogo de integráveis + dados de demonstração
│   ├── resources/views/pdf/         # Template Blade para PDF de Solicitação de Coleta
│   ├── routes/api.php               # Definição das rotas REST
│   ├── docker-entrypoint.sh         # Espera o PostgreSQL, migra, semeia e sobe php-fpm + nginx
│   └── Dockerfile                   # Imagem PHP com pdo_pgsql (pdo_mysql só para importação)
│
├── src/                             # Frontend React (TanStack Start)
│   ├── routes/                      # File-based routing (TanStack Router)
│   ├── components/ui/               # Primitivos shadcn/ui (Radix)
│   ├── shared/components/           # Átomos, Moléculas, Organismos
│   ├── hooks/                       # useAuth
│   └── lib/                         # api.ts, utils, config
│
├── docker-compose.yml               # Orquestra postgres (127.0.0.1:5432) + backend + worker + frontend (:3000)
├── postgres-init/                   # 01-banco-de-testes.sql: cria interlinkedlog_test na 1ª subida
├── scripts/                         # backup-postgres.sh, restore-postgres.sh, integration-check.sh, carrier-api-check.sh
├── start.sh                         # Sobe backend + frontend em dev
├── stop.sh                          # Para todos os processos
└── test-all.sh                      # 30 testes automatizados via curl
```
