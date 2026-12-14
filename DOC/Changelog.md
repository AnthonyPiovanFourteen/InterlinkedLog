<p align="center">
  <img src="../public/logo.png" alt="InterlinkedLog" height="80">
</p>

# Histórico de evolução

Registro das mudanças estruturais do sistema. A entrada mais recente fica no
topo; as anteriores (sem data) seguem em ordem cronológica, da mais antiga para a
mais nova. Cada bloco terminou com a suíte verde e foi revisado antes do seguinte.

---

## Fuso de Brasília, validade da cotação e formatação do chat

*2026-12-14*

- **Horário de Brasília nos dados que aparecem como estão:** o backend continua
  em UTC (`created_at` e afins), mas eventos de rastreio criados pelo servidor
  ("Coleta Agendada" ao contratar, "Entregue" ao anexar o comprovante), validade
  da cotação, números `COT-`/`SC-` e as datas do PDF da solicitação de coleta
  usam `config('app.local_timezone')` (`APP_LOCAL_TIMEZONE`, padrão
  `America/Sao_Paulo`). Antes, uma contratação às 19h aparecia como 22h, e depois
  das 21h tudo saía com a data do dia seguinte. A tela de Rastreamento também
  mandava a data do evento manual em UTC (`toISOString()`); agora manda a local.
- **Cotação vencida expira sozinha:** `EXPIRADA` existia mas nunca era aplicada —
  cotação com `valid_until` no passado seguia "Válida" e podia ser contratada. O
  repositório calcula o status na leitura (`Quotation::statusOn()`), então lista,
  filtros, painel, contratação e chat veem a mesma coisa sem depender de job. Ela
  vale até o fim do dia de `valid_until` em Brasília. Contratar devolve `422`; o
  chat recusa já no primeiro passo, sem pedir confirmação.
- **Chat:** respostas da IA com Markdown (`**negrito**`, crases, cercas de código,
  "* " de lista) aparecem sem asterisco nem crase soltos; "2 * 3" não vira
  negrito. O texto do usuário aparece exatamente como foi digitado.
- **Contratar pela tela:** o "Confirmar contratação" fecha quando a cotação deixa
  de aceitar contratação (contratada agora ou recusada pelo servidor).
- 11 testes novos no backend (382 na suíte, verdes com o relógio em cinco horários
  do dia) e 9 no frontend (63).

**Deploy:** sem migration. Reconstruir backend, worker e scheduler
(`docker compose up --build -d`) — o worker é quem contrata pelo chat. Eventos e
cotações gravados antes continuam com a data e hora antigas.

---

## Autenticação por cookie e importação CSV (Fase 4.7)

*2026-12-14*

- **Login por cookie `httpOnly`:** o backend define `auth_token` (httpOnly,
  SameSite=Lax) e `csrf_token`; o frontend não guarda mais o token no
  `localStorage`. O JSON do login continua devolvendo `token` para clientes de
  API.
- **CSRF double-submit:** mutações autenticadas por cookie exigem
  `X-CSRF-Token`; Bearer continua isento. Sem o header → `419`.
- **Importação CSV de rastreio:** `POST /tracking/import` (Admin) aceita até
  1.000 linhas, é idempotente por `external_id`, só aplica em contratos manuais,
  avança o status e gera as mesmas notificações do evento manual.
- 9 testes novos de cookie/CSRF e CSV (371 na suíte).

---

## Regras comerciais e notificações (Fase 4.6)

*2026-12-13*

- **Frete mínimo:** não é regra do sistema. Taxas legadas `frete_minimo` e
  `cubagem` são ignoradas; a cubagem entra pelo peso faturável (maior entre real
  e cubado, fator 300).
- **Acentos:** o motor normaliza cidade em PHP, então “Marilia” casa com
  “Marília”.
- **Validade da cotação por empresa:** `quotation_validity_days` (1–90, padrão
  7), configurável em Atendimento → Configuração → Cotações; novas cotações usam
  o valor, as antigas mantêm o prazo original.
- **Notificações:** o sino é sempre gravado; a matriz controla só o e-mail.
  Padrão de e-mail: ENTREGA/ATRASO/POD ligados, RASTREIO desligado. Vários
  destinatários separados por vírgula.
- **POD e faturas:** o pagamento exige contrato com POD; sem comprovante → 422
  com a NF pendente. O detalhe da fatura expõe `contract_has_pod`.
- **Decisões registradas:** sem expurgo de dados; backup apenas local por
  enquanto; Gmail como provedor de e-mail; modelo Gemini 3.5 Flash Lite com
  reserva OpenRouter.
- 8 testes novos; suíte em **362** testes.

---

## Redundância de provedor de IA (Fase 4.5)

*2026-12-13*

- **Failover OpenRouter → Google AI Studio**: com `LLM_FALLBACK_PROVIDER` e
  `LLM_FALLBACK_API_KEY`, o chat tenta a reserva quando o principal falha
  (rede, 429, 5xx ou chave), antes de cair no assistente por regras.
- A cadeia divide o prazo entre os provedores e reaproveita a mesma conversa e
  as mesmas ferramentas; ferramenta já executada **não roda de novo** no
  failover.
- A tela de configuração mostra o provedor de reserva e o **Testar IA** usa a
  cadeia, indicando quando quem respondeu foi a reserva.
- 4 novos testes de failover, dupla falha, ferramenta sem duplicação e
  diagnóstico; suíte em **354** testes.

---

## Preferências de notificação (Fase 4.4)

*2026-12-13*

- **Matriz por empresa e tipo** (`RASTREIO`, `ENTREGA`, `ATRASO`, `POD`) para
  sino e e-mail, configurada em Atendimento → Configuração (Admin).
- Sem linha salva, todos os canais ficam ligados; o sino e o e-mail são
  independentes e o e-mail continua dependendo do endereço configurado.
- `CompanyNotifier` respeita a matriz: desligar o sino evita a linha em
  `app_notifications`; desligar o e-mail evita o job, sem afetar o outro canal.
- `GET/PUT /notifications/settings` agora devolve/aceita `preferences`, com
  validação das chaves e dos dois canais; escrita só de Admin.
- 7 novos testes de defaults, matriz, validação, permissão e combinações de
  canais; suíte em **350** testes.

---

## Alertas por e-mail (Fase 4.3)

*2026-12-13*

- **E-mail por empresa** para as notificações de entrega, ocorrência, atraso e
  POD, configurado em Atendimento → Configuração (Admin). Vazio desliga o
  canal; o sino in-app continua.
- Envio assíncrono pelo `worker` (`SendNotificationEmailJob`, 3 tentativas,
  timeout de 30 s). O endereço é lido no envio: limpar o campo cancela jobs
  pendentes.
- Template `emails.notification` com tipo, título, corpo e link do
  rastreamento.
- SMTP via `MAIL_*`; sem `MAIL_MAILER=smtp` a mensagem fica no log, sem falhar
  a operação que gerou a notificação.
- 6 novos testes de configuração, validação, permissão, envio, ausência de
  endereço e leitura no envio; suíte em **343** testes.

---

## Webhook de entrada de rastreio (Fase 4.2)

*2026-12-13*

- **Token por empresa** para a transportadora/ERP empurrar ocorrências:
  gerado em Atendimento → Configuração, guardado como SHA-256, exibido uma
  única vez; regenerar invalida o anterior.
- Endpoint público `POST /api/v1/tracking/webhook` com `X-Webhook-Token`.
  Identifica a contratação por `contract_id`, `document_number`, `nf_number`
  ou `cte_number`.
- Eventos com `external_id` são **idempotentes**; entram com origem `api`,
  atualizam o status, criam notificação e aparecem no rastreamento. O status
  só avança (evento atrasado não regride a etapa) e contrato cancelado é
  terminal.
- Payload aceita até 50 eventos por chamada; token inválido → 401; contratação
  de outra empresa → 404.
- Tela de configuração mostra URL, token e exemplo de payload.
- 10 novos testes de token, idempotência (inclusive id estável), status
  monotônico, notificação, 401/422, 404, regeneração e permissão; suíte em
  **337** testes.

---

## Rastreio e notificações (Fase 4.1)

*2026-12-13*

- **POD/comprovante de entrega:** upload de PDF/JPG/PNG no rastreamento, com
  download. Ao anexar, o contrato vira `Entregue`, um evento `Entregue` é
  criado se ainda não existir e o arquivo fica no volume `backend-storage`.
- **Notificações in-app:** sino no cabeçalho com contador de não lidas, lista
  das últimas 50, marcar uma/todas como lidas. Tipos: rastreio, entrega,
  comprovante e atraso.
- **Alerta de atraso:** comando `tracking:alerts` (a cada 6 horas) cria no
  máximo uma notificação por contrato a cada 24h; data prevista =
  `created_at + deadline`.
- **Correção:** a atualização de status por evento agora usa
  `Contract::withStatus()`, preservando `tracking_mode`, `tracking_gateway` e o
  POD (antes o construtor manual podia resetar o modo de rastreio).
- 5 novos testes de POD, notificações, leitura, tenancy e atraso; suíte em
  **327** testes.

---

## Documentos fiscais (Fase 3.1)

*2026-12-13*

- Novo módulo **Documentos**: importa XML autorizado/protocolado de **NF-e** e
  **CT-e**, sem emitir, assinar ou substituir o emissor fiscal.
- Parser extrai chave de acesso, série, número, emissão, emitente, destinatário,
  valor, peso, itens e, no CT-e, as chaves das NF-e cobertas.
- XML armazenado no volume `backend-storage`, com download; documentos
  deduplicados por chave/tipo/empresa.
- Lista com filtros por tipo, chave/número/emitente e período; vínculo manual ao
  contrato.
- Leitura liberada para a empresa; upload e vínculo restritos a Admin.
- 7 novos testes de upload/parsing, CT-e, vínculo, duplicidade, XML inválido,
  tenancy e permissões; suíte em **322** testes.

---

## Cotação completa (Fase 2.1)

*2026-12-13*

- A cotação passou a aceitar **endereço completo** de coleta/entrega, data
  prevista de coleta, modal, tipo de operação e condição CIF/FOB.
- **Itens de carga** com quantidade, valor unitário, peso e dimensões
  (largura/altura/profundidade). O volume é calculado das dimensões quando
  elas existem; o peso cubado usa `volume × QUOTATION_CUBAGE_FACTOR`
  (padrão 300 kg/m³) e o peso faturável é o maior entre real e cubado.
- A cubagem entra no motor **somente quando há itens dimensionados**;
  cotações antigas ou sem itens continuam usando o peso informado.
- Novo `quote_number` legível (`COT-AAAAMMDD-XXXXXX`) por empresa, com índice
  único; o XML da NF-e agora também preenche os endereços.
- 5 novos testes de cotação completa; suíte em **315** testes.

---

## Faturas de frete (contas a pagar)

*2026-12-13*

- Novo módulo **Faturas**, restrito a administradores: cadastro manual da
  fatura da transportadora, vínculo com um ou mais contratos, comparação entre
  valor contratado/cobrado/aprovado, status, contestação/cancelamento,
  pagamento total ou parcial e anexo PDF/XML/imagem.
- Fluxo `RECEBIDA → EM_CONFERENCIA → APROVADA → PAGA`, com `CONTESTADA` e
  `CANCELADA`; “vencida” é derivado do vencimento.
- Resumo de em aberto, vencidas, pagas no mês e divergências; auditoria de
  criação, edição, aprovação, pagamento, contestação, cancelamento e anexo.
- Anexos no volume `backend-storage` (`/app/storage/app`), fora do `pg_dump`;
  o backup do volume precisa ser agendado à parte.
- Sem ERP, emissor fiscal ou integração bancária: o lançamento é manual. A
  estrutura fica pronta para receber essas integrações depois.
- **Inspiração:** o desenho partiu de conceitos de TMS (cotação, fatura,
  NF-e/CT-e), mas a implementação é própria — sem copiar código, endpoints,
  textos ou telas de terceiros.
- **Testes:** 11 novos testes de fluxo, tenancy, permissões e anexo; suíte em
  **310** testes.

---

## Preparação para deploy em VPS

*2026-12-07*

- **Build:** os pins de `apk` do backend foram removidos — o repositório Alpine
  mantém só a versão mais recente, e o `nginx=1.30.8-r0` sumiu, derrubando os
  jobs `build` e `integration` do CI. A base continua fixada por digest; o
  `hadolint` tem a supressão documentada `DL3018`.
- **Proxy TLS:** o `server.mjs` deixou de fixar `X-Forwarded-Proto: http`.
  Agora preserva `X-Forwarded-For/Proto/Host` apenas de um IP listado em
  `TRUSTED_PROXY_IPS`; de cliente direto, substitui pelos dados da conexão. O
  backend aceita proxies extras via `TRUSTED_PROXIES` (default: `172.28.0.10`,
  o frontend).
- **CORS:** `config/cors.php` restringe as origens ao `APP_URL` (ou
  `CORS_ALLOWED_ORIGINS`); o `ForceJsonResponse` não injeta mais
  `Access-Control-Allow-Origin: *`.
- **Primeira execução:** o quick start agora cria o `.env` e liga
  `DEMO_MODE=true` para o login de demonstração; o README ganhou o roteiro de
  VPS (APP_KEY, TLS, firewall, backup). `FRONTEND_BIND` permite publicar a
  porta 3000 só em `127.0.0.1`.
- **Testes:** `CorsTest` (2) e a checagem de forja de XFF via `:3000` no
  `integration-check.sh`; suíte em **299** testes.

---

## PostgreSQL, cadastro único de transportadoras e atendimento com IA

*2026-12-01*

Três mudanças entregues juntas, na branch
`melhorias-postgres-transportadoras-atendimento`.

### MySQL → PostgreSQL 18

| | |
|---|---|
| **Serviço** | `mysql` virou `postgres` (`postgres:18-alpine`), volume `postgres-data` em `/var/lib/postgresql`, porta só em `127.0.0.1:5432`, healthcheck `pg_isready`, banco criado com `--encoding=UTF8 --locale=C.UTF-8`. Variáveis da raiz passaram de `MYSQL_*` para `POSTGRES_DB`, `POSTGRES_USER` e `POSTGRES_PASSWORD`. |
| **Acento e caixa** | No MySQL a collation `utf8mb4_unicode_ci` ignorava acento e caixa **sem ninguém pedir**. No PostgreSQL isso ficou explícito: extensão `unaccent`, função imutável `immutable_unaccent(text)`, índice da rota em `(destination_uf, lower(immutable_unaccent(destination_city)))` e e-mail único em `lower(email)`. O helper `TextMatch` faz a comparação nos repositórios (rota, origem da transportadora, busca de cotação). Login por e-mail não diferencia caixa. |
| **UUID nativo** | Parâmetro de rota com uuid malformado vira **404** no roteador (`Route::patterns`); id malformado no corpo vira **422** (regra `uuid`). Para o que escapar (filtro em query string), o `bootstrap/app.php` converte SQLSTATE `22P02` em 404. |
| **Backup** | `backup-mysql.sh`/`restore-mysql.sh` viraram `backup-postgres.sh` (`pg_dump -Fc`, arquivo `.dump`) e `restore-postgres.sh <arquivo> [banco]` — o segundo argumento restaura num banco separado, para validar. |
| **Importação** | Novo `php artisan db:import-mysql [--dry-run] [--force]`: lê a instalação antiga pela conexão `mysql_legacy`, copia as 16 tabelas de negócio em ordem de FK numa transação só, converte `tinyint` em boolean, confere a contagem por tabela antes do commit e unifica transportadoras duplicadas. O `migrate-sqlite-to-mysql.php` saiu (obsoleto). |
| **Build** | `backend/Dockerfile` instala `libpq-dev` e `pdo_pgsql` (o `pdo_mysql` fica só para a importação). Os pins de versão do `apk` foram atualizados — os antigos tinham saído do repositório Alpine e o build quebrava. |
| **CI** | Job de testes com serviço `postgres:18-alpine` e extensão `pdo_pgsql`. |

**Não mudou:** o motor de cotação valida a rota em PHP e continua sem casar
cidade sem acento — a pendência ao mantenedor segue aberta. A camada SQL continua
ignorando acento, como antes.

### Cadastro único de transportadoras

A tabela `carriers` já era global, mas nada impedia a mesma transportadora de
entrar duas vezes ("Braspress" e "BRASPRESS", ou a matriz e uma filial).

- **Identidade é a raiz do CNPJ** (8 primeiros caracteres): matriz e filiais são
  a mesma transportadora. Sem CNPJ (catálogo de integráveis), vale o nome
  normalizado (`name_key`: sem acento, caixa, pontuação e sufixo societário).
  Homônimos com raízes diferentes são empresas diferentes e são permitidos.
- **CNPJ validado com dígito verificador**, aceitando o formato alfanumérico da
  Receita (IN RFB 2.229/2024, emitido desde julho de 2026). Gravado sempre com
  máscara canônica.
- A migration unifica as duplicatas existentes (`CarrierRegistryConsolidator`):
  mantém o cadastro com CNPJ (depois o mais antigo), completa campos vazios e
  reponta tabelas de frete, resultados de cotação, contratos e credenciais. Se
  a mesma empresa tiver tabelas com a mesma vigência nos dois cadastros, **aborta**
  pedindo ajuste manual — não perde dado em silêncio.
- **Exclusão protegida:** antes, excluir uma transportadora apagava em cascata
  tabelas e contratos **de outras empresas**. Agora, em uso, `DELETE` devolve
  `409` com a contagem de uso somando todas as empresas.
- Novo `GET /carriers/lookup?cnpj=` — diz se a transportadora já está no
  cadastro único ou traz os dados públicos da Receita (BrasilAPI).
- A tela começa pelo CNPJ. O upload de tabela de frete do formulário, que **não
  fazia nada**, passou a importar um `.json` no formato de
  `examples/tabela-frete-*.json`.

### Atendimento com IA dentro da plataforma

> **Decisão: chat com IA dentro da plataforma em vez de WhatsApp.** O desenho
> inicial desta entrega atendia pelo WhatsApp (Cloud API da Meta) e foi
> substituído antes de ir para a `main`. O chat sabe quem é o usuário
> autenticado e de qual empresa, então responde com os dados daquela empresa e
> com as permissões daquele usuário, sem identificar pessoas pelo telefone; não
> depende de aprovação da Meta, de número de WhatsApp Business nem de mensagem
> paga; funciona com provedores gratuitos (OpenRouter, Google AI Studio) e, sem
> chave, responde por regras. Com o chat integrado com IA dentro da plataforma
> obtivemos melhor performance e precisão nas respostas. As empresas médias
> continuam com a integração sistêmica por webhook.

- Botão **Assistente** no topo de toda tela (o chat abre numa gaveta lateral) e
  tela **Atendimento**, com as abas Chat, Conversas (Histórico, para usuário
  comum) e Configuração (admin).
- O chat responde com os dados da empresa do usuário logado e com as permissões
  dele: rastreia entregas, lista contratações, cota e contrata (com confirmação
  explícita). As permissões ficam no servidor (`SupportToolbox`), não no prompt.
- IA por qualquer API no formato da OpenAI (`OpenAiCompatibleClient`, function
  calling): OpenRouter (padrão, `openrouter/free`) ou Google AI Studio
  (`gemini-flash-latest`), os dois com plano gratuito, configurados pelas
  variáveis `LLM_*`. Sem `LLM_API_KEY`, responde um assistente por regras com as
  mesmas ferramentas — a demonstração funciona sem conta. **Testar IA**, na
  Configuração, confere chave, modelo e suporte a ferramentas.
- Quando a IA não resolve (ou o usuário pede uma pessoa), a conversa passa para o
  administrador da empresa, que responde pela aba Conversas.
- A cotação foi extraída do `QuotationController` para o `CreateQuotationUseCase`,
  compartilhado com o chat.
- Contratação e evento de rastreio viram eventos (`contrato.criado`,
  `rastreio.atualizado`) para o webhook da empresa, assinados com HMAC-SHA256 —
  a integração sistêmica, para empresas com ERP/CRM.
- Em **Usuários**, as opções de papel foram corrigidas para "Usuário"/"Admin" —
  as antigas (Operacional, Financeiro, Consulta) não existiam no backend e davam
  422.

### Qualidade

| | |
|---|---|
| **Testes** | 168 → **297** no backend (contando as duas revisões abaixo), todos verdes em PostgreSQL |
| **Novos** | `PostgresBehaviorTest`, `CarrierRegistryTest`, `CarrierIdentityTest` (unit), `SupportChatTest`, `OpenAiAssistantTest` (provedor simulado com `Http::fake()`, nos formatos do OpenRouter e do Gemini), `SupportSettingsTest`, `CompanyWebhookTest` |
| **Ajustados** | `DatabaseIntegrityTest` lê índices por `Schema::getIndexes`; `RepositorySaveAtomicityTest` confere a classe SQLSTATE 23 (o PostgreSQL devolve 23503/23502) |

**Conhecido, não alterado:** o teste do Vitest `fmtDate formats pt-BR date` já
falhava na `main` quando o fuso da máquina não é `America/Sao_Paulo`.

### Revisão de segurança e consistência

Revisão adversarial ("pente fino") feita depois da entrega acima. Algumas
regras descritas nas seções anteriores mudaram aqui — vale o que está nesta
seção.

**Cadastro de transportadoras**

- **CNPJ inválido herdado não é identidade.** O backend antigo aceitava qualquer
  texto ("N/A", zeros, dígito errado). Esse valor vai para a coluna nova
  `carriers.legacy_cnpj` e o cadastro fica sem CNPJ. Só CNPJ válido agrupa
  duplicatas: duas empresas com o mesmo CNPJ fictício **não** são fundidas.
- **CNPJ preenchido pode ser corrigido** enquanto nenhuma outra empresa usa a
  transportadora (antes: nunca); se outra usa → `409` com `data.fields: ["cnpj"]`.
- **CNPJ novo é conferido na Receita** (completar ou corrigir): se o nome do
  cadastro não bate com o nome fantasia nem com a razão social → `422` com
  `data.receita`. Receita fora do ar ou CNPJ não encontrado → permite (não há
  como conferir).
- **Completar CNPJ é condicional** (`UPDATE ... WHERE cnpj = ''`): de duas
  empresas completando ao mesmo tempo, a segunda recebe `409`.
- **Cadastro compartilhado:** se outra empresa usa a transportadora, uma empresa
  só completa campos em branco; renomear, inativar ou trocar valor preenchido →
  `409` com `data.fields`. Reativar é sempre permitido — uma empresa não fica
  presa depois que outra inativou.
- **FKs para `carriers` passaram de `CASCADE` para `RESTRICT`** (`freight_tables`,
  `quotation_results`, `contracts`, `carrier_credentials`): o banco recusa
  excluir transportadora em uso mesmo numa corrida entre a contagem e o
  `DELETE`. A mensagem do `409` indica inativar as próprias tabelas de frete e
  integrações.
- `GET /carriers/lookup` devolve também `incomplete` (cadastro do catálogo sem
  CNPJ cujo nome está contido no nome da Receita) e o `POST /carriers` responde
  `409` apontando para ele: a tela sugere completar em vez de criar outro. O
  `CarrierCatalogSeeder` não recria o item do catálogo quando já existe cadastro
  cujo nome o contém.
- Cadastro concorrente do mesmo CNPJ → `409` (antes um dos dois dava `500`).
  Listagem em ordem alfabética sem acento nem caixa.
- UF gravada em maiúsculas nas rotas de frete; a importação converte as colunas
  de UF (o MySQL comparava sem caixa).
- Mais de uma tabela de frete ativa da mesma transportadora para a empresa:
  escolha determinística — a vigente hoje e, entre elas, a de início mais
  recente.
- Falha de rede na BrasilAPI ou no ViaCEP vira "indisponível"/`503`, não `500`.
- A migration do `unaccent` detecta o schema da extensão já instalada (o
  Supabase a instala em `extensions`).

**Importação (`db:import-mysql`)**

- Recusa origem sem a migration `2026_09_28_120000_add_tracking_mode_to_contracts`
  e pede para atualizar o MySQL antes — as migrations de dados anteriores a ela
  não são reaplicadas no PostgreSQL.
- As tabelas `support_*` contam como "destino com dados", e o `--force` as apaga
  também.
- Lista os CNPJs inválidos movidos para `legacy_cnpj`. Instalação nova (sem
  empresas, só com o catálogo do boot) não precisa de `--force`.

**Usuários e sessão**

- **Bug anterior a esta entrega, corrigido:** qualquer usuário comum podia se
  promover a Admin pelo `PUT /users/{id}`. Agora só admin cria, exclui e muda
  papel ou status; usuário comum edita só o próprio nome; admin não muda o
  próprio papel nem status (`422`).
- Usuário inativado ou excluído perde a sessão na hora: o token é revogado e o
  `validateToken` confere o status.

**Atendimento**

- Uma conversa aberta por usuário: uma trava (`Cache::lock`) impede que duas
  mensagens simultâneas (duas abas) abram duas. Conversa encerrada não é
  reaberta (`422`) — daria duas abertas ao mesmo usuário.
- Conversa com a IA parada há mais de 24h é encerrada e a próxima mensagem abre
  outra (a transcrição reenviada ao modelo fica limitada); conversa esperando o
  administrador não expira.
- Usuário comum vê só as próprias conversas (`404` para as dos outros); só
  admin assume, devolve à IA, encerra e responde (`403`). Usuário excluído: a
  conversa fica no histórico, sem autor.
- As ferramentas reconferem a cada uso que o usuário da conversa existe, é da
  empresa e está ativo — a resposta roda na fila, depois da requisição.
  `contratar_frete` recusa cotação de outra empresa.
- Status e "aguardando resposta" são atualizados de forma pontual e condicional
  (`changeStatus`/`markAwaiting`), sem regravar a linha inteira.
- `AnswerChatMessageJob`: `tries` 5 e `maxExceptions` 1, timeout de 180 s com
  `failOnTimeout`. Espera a trava da conversa por 30 s; ocupada, volta para a
  fila (15 s) na fila real e passa para o administrador na síncrona. Falha
  definitiva → administrador, e a conversa sai de "digitando". Se o
  administrador assumiu ou encerrou durante a geração, a resposta da IA é
  descartada; com duas mensagens seguidas, o "digitando" continua até a
  resposta da última. `DB_QUEUE_RETRY_AFTER` 240 no compose, acima do timeout
  do job — senão outro worker pegaria o job em andamento e a resposta sairia
  duas vezes.
- IA: prazo de 140 s por resposta e no máximo 6 chamadas ao modelo; `429`,
  `502` e `503` do provedor com até 2 novas tentativas dentro do prazo; ao
  modelo vão só as últimas 40 entradas da transcrição (a inteira fica
  guardada); a mensagem do assistente é reenviada sem alteração (campos de
  raciocínio do Gemini e do OpenRouter), e chamada de ferramenta com id vazio
  ganha um id gerado; toda chamada de ferramenta fica com resposta (a troca é
  selada), senão o provedor recusaria o histórico; falha do provedor antes de
  qualquer ferramenta → regras, depois de uma ferramenta → administrador;
  filtro de conteúdo → administrador; erro inesperado de ferramenta → erro
  genérico, sem detalhe interno.
- **Rate limit por sessão.** A prioridade de middleware do Laravel roda o
  `ThrottleRequests` antes do `auth.token`, então o `throttle:api` não via o
  usuário e limitava por IP: todo mundo atrás do mesmo endereço (escritório,
  proxy) dividia 60 requisições por minuto — e o chat consulta a resposta a
  cada 2 s. O limitador `api` passou a 60/min por token de sessão mais 600/min
  por IP; o limite do chat (12 mensagens/min por usuário) fica no controller,
  onde o usuário é conhecido.

**Webhook de saída (SSRF)**

- A URL só é aceita se **todos** os IPs do host forem públicos (inclui IPv4
  embutido em IPv6 e CGNAT), com HTTPS em produção e sem usuário/senha.
  Conferida ao salvar (`422`) e de novo no envio, com o IP fixado na conexão
  (`CURLOPT_RESOLVE`); redirecionamento não é seguido.
- Falha inesperada no envio é registrada e retentada; nunca derruba a operação
  que gerou o evento.

**Infraestrutura e scripts**

- `backup-postgres.sh` grava em `.partial`, valida com `pg_restore --list` e só
  então renomeia — falha não deixa arquivo com cara de backup.
- `restore-postgres.sh` valida o arquivo antes de tocar no banco. No banco da
  aplicação: para `backend` e `worker`, recria o banco (`dropdb`/`createdb`),
  restaura com `pg_restore --single-transaction --exit-on-error` e sobe os dois
  de volta; o boot aplica as migrations que faltarem, então voltar para um dump
  antigo funciona. Com o 2º argumento, recria o banco separado do zero. Antes
  era `pg_restore --clean --if-exists` sobre o banco em uso, que deixava para
  trás as tabelas de migrations mais novas que o dump.
- Healthcheck do postgres com `pg_isready -h 127.0.0.1`: pelo socket, o servidor
  temporário do initdb respondia "pronto" antes da hora.
- O `backend/Dockerfile` instala `pcntl`: sem ele o worker não aplica o timeout
  dos jobs.

**Frontend**

- `src/lib/api.ts` mostra a primeira mensagem de validação (antes, "Erro 422").
- Transportadoras: trocar o CNPJ limpa os dados da Receita da consulta anterior;
  a tela sugere completar o cadastro do catálogo; o CNPJ é editável na edição.

**Testes:** `Http::preventStrayRequests()` no `ApiTestCase` — nenhum teste usa
a internet. Novos: `UserPermissionsTest` e `WebhookSsrfTest`; os casos de
concorrência, falha e limite do chat estão no `SupportChatTest`.

**Pendência registrada (anterior à revisão):** tabela de frete vencida ainda
pode ser usada na cotação quando é a única ativa da transportadora para a rota.

### Segunda rodada de validação

Nova validação do chat e das entradas numéricas, depois da revisão acima. Vale
o que está nesta seção onde ela muda o que foi descrito antes.

**Chat: espera e entrega da resposta**

- Coluna nova `support_messages.needs_reply`: a mensagem do usuário enviada com
  a conversa na IA fica marcada como esperando. `awaiting_reply` passou a ser
  derivado num único `UPDATE` (`refreshAwaiting`: status `ia` e alguma
  mensagem com `needs_reply`), no lugar do `markAwaiting`. O job fecha a espera
  com `completeReply`, numa transação que trava a mensagem do usuário e grava
  resposta, transcrição e `needs_reply = false` juntas. Job repetido (worker
  morto depois de responder) não responde duas vezes, e respostas que terminam
  fora de ordem não deixam mais o "digitando…" ligado para sempre.
- O assistente não grava mais a transcrição: devolve-a no `SupportReply`
  (`transcript`, `acted`) e o job a grava junto com a mensagem, só se a
  resposta for entregue. Entrega quando a conversa continua com a IA (ou a
  transferência foi da própria resposta) **ou** quando uma ferramenta criou
  algo (cotação ou contratação) — aí chega mesmo que o administrador tenha
  assumido, como registro do que foi feito. Resposta descartada não entra na
  transcrição (só a mensagem do usuário).
- Mensagens trocadas com o administrador entram na transcrição — as do usuário
  em `humano`, com o prefixo "(mensagem enviada ao administrador)", e as
  respostas do administrador, como `assistant`, com "(resposta do
  administrador da empresa)" —, para a IA ter o contexto se a conversa voltar
  para ela. Mensagens de texto seguidas do mesmo papel são juntadas antes do
  envio (há provedores que exigem alternância).
- Fila síncrona com a conversa ocupada: o job responde "Ainda estou terminando
  a resposta anterior…" pedindo para reenviar, e a conversa segue com a IA
  (antes, ia para o administrador e a resposta em andamento era descartada). O
  `failed()` avisa o usuário e passa para o administrador só se a mensagem
  ainda esperava resposta.
- Ações do administrador condicionais no próprio `UPDATE`: responder assume
  primeiro (`humano` só a partir de `ia`/`humano`) e só grava a mensagem se
  conseguiu (`422` "Conversa encerrada", senão); `PATCH` para `ia`/`humano` só
  a partir de `ia`/`humano` (`422`), encerrar sempre. Cobre o usuário clicando
  em **Nova conversa** entre a leitura e a gravação.

**Contratação pelo chat**

- Pela IA, duas etapas conferidas no servidor (`SupportToolbox::contract`): a
  primeira chamada (com `usuario_confirmou=true`) só registra a proposta
  (cotação, transportadora e quantas mensagens o usuário já mandou) e devolve
  "Confirmação pendente…"; a contratação só acontece numa chamada para a mesma
  opção quando o usuário mandou exatamente uma mensagem depois disso (a
  resposta à pergunta de confirmação).
- Pelas regras, *contratar N* passa pelo `contractConfirmedByUser` e só vale
  como a mensagem logo depois da cotação das regras: qualquer outra mensagem
  esquece a cotação guardada, e uma resposta da IA também
  (`forgetPendingQuote`) — *contratar 1* depois de uma falha do provedor não
  contrata uma cotação antiga.

**Ferramentas e IA**

- Números vindos do modelo só como número JSON ou texto sem ambiguidade
  (`^\d+([.,]\d{1,2})?$`): "2.500,00" ou "1.200" são recusados com mensagem
  clara (antes, `(float)` os lia como 2,5 e 1,2). CEP normalizado para 8
  dígitos (senão, recusado). O resultado da cotação repete `peso_kg`,
  `valor_mercadoria` e `volumes`. Id inventado (não uuid) devolve "Cotação não
  encontrada", e transportadora fora das opções é recusada, em vez de erro de
  SQL. As regras leem peso no formato brasileiro ("1.200 kg" = 1200) e mostram
  peso e valor na resposta da cotação.
- Teto por empresa: `LLM_COMPANY_CALLS_PER_HOUR` (padrão 100, repassado pelo
  compose ao backend e ao worker; `services.llm.company_calls_per_hour`)
  chamadas ao provedor por empresa por hora. Acima dele, aquela empresa é
  atendida pelas regras — a chave é uma só para a plataforma.
- Histórico enviado ao provedor limitado a 40 entradas **e** ~24.000
  caracteres, sempre começando numa mensagem do usuário.
- Parâmetros por provedor: com `gemini`, sem `temperature` (o Google recomenda
  manter a padrão, 1.0, nos Gemini 3 — abaixo disso podem entrar em loop),
  `reasoning_effort: "low"` e o dobro de `max_tokens`; os demais recebem
  `temperature: 0.2`. Campos próprios de um provedor saem no envio para outro
  (`extra_content` só para `gemini`, `reasoning_details` só para `openrouter`,
  nenhum para `custom`): trocar de provedor no meio da conversa não envia
  campos desconhecidos.

**Limites de entrada**

O PostgreSQL recusa número maior que a coluna, e isso virava `500`. Agora:
cotação com `weight` até 999.999,99, `volume` até 99.999,999, `cargo_value` até
99.999.999,99 e `boxes` até 100.000 (constantes em `Domain\Entities\Quotation`);
em `GET /quotations`, `search` e `status` precisam ser texto (`?search[]=x` era
`500`); tabela de frete com faixas de peso até 999.999,99, valores e taxas até
99.999.999,99, percentual até 100 e prazo da rota até 365 dias. O motor de
cotação pula a opção cujo total passaria de 99.999.999,99.

**Frontend**

- O chat consulta a cada 2,5 s enquanto espera a resposta (também quando a
  última mensagem é do usuário e a conversa está com a IA) e a cada 5 s com o
  administrador; na tela de conversas, a lista a cada 15 s e a conversa
  selecionada a cada 2,5 s/5 s.
- O campo de mensagem só é limpo depois que o envio dá certo: com `429` ou
  `422`, o texto fica.

**Testes:** novo `InputLimitsTest`; mais casos no `SupportChatTest` (job
repetido, respostas fora de ordem, conversa ocupada na fila síncrona, entrega
depois de o administrador assumir, transcrição com o administrador) e no
`OpenAiAssistantTest` (contratação em duas etapas, números ambíguos, teto por
empresa, histórico por tamanho, parâmetros e troca de provedor). Total:
**297** no backend, todos verdes.

---

## Migração para MySQL

O sistema nascia em SQLite. A troca foi feita em fases, começando pelo que o
SQLite **mascarava**.

| | |
|---|---|
| **Concorrência** | O SQLite serializa escritas, o que escondia condições de corrida. A contratação passou a rodar em `DB::transaction` com trava pessimista na cotação — sem isso, duas requisições simultâneas gerariam dois contratos para a mesma cotação. |
| **Isolamento de tenant** | `carriers` era catálogo global mas o repositório ignorava `company_id`; `freight_tables` não tinha a coluna. Decisão: transportadora é catálogo compartilhado, tabela de frete é privada. Aplicado por Global Scope, não por checagem manual. |
| **Chave primária** | UUID v4 aleatório como PK clusterizada fragmenta o índice no InnoDB. Padronizado em `Str::orderedUuid()`. |
| **Datas** | `timestamp` → `datetime`: no MySQL o primeiro sofre conversão de fuso e tem faixa 1970–2038. |
| **Infraestrutura** | Serviço MySQL, backup com restauração testada, e a migração de dados propriamente dita. |

---

## Correção de precificação

Dois defeitos no motor que produziam **preço errado em contrato com valor
vinculante**:

- As faixas de peso vinham **apenas da primeira rota** da tabela, então o frete
  de um destino era calculado com a tabela de outro
- O prazo vinha da primeira faixa, não da que casava com o peso
- Taxa percentual era cobrada **duas vezes** — o valor cru somado junto do
  percentual

Corrigir expôs lacunas entre as faixas (`[0,30]` e `[31,100]` não cobriam 30,5),
que passaram a ser degraus contínuos.

**Pendência registrada:** `frete_minimo` e `cubagem` continuam somados como taxas
em reais. A semântica provável é piso e fator kg/m³, mas **quem define é a tabela
da transportadora** — e o modelo não permite que ela declare o comportamento de
uma linha.

---

## Segurança

- Guarda no boot: `APP_ENV=production` com a chave pública do compose **aborta**
- `POST /register` removido — criava empresa e Admin sem aprovação
- Rate limiting: 5 tentativas/min no login, 60/min no grupo autenticado
- `TrustProxies` restrito ao IP do proxy, com a porta do backend despublicada —
  confiar amplamente permitiria forjar `X-Forwarded-For` e escapar do throttle

---

## Runtime de produção

`php artisan serve` era single-threaded e atendia **uma requisição por vez**.
Substituído por nginx + php-fpm: **191 → 350 req/s** medidos.

O frontend passou a servir build de produção com SSR — descobriu-se no caminho
que ele **nunca havia renderizado uma página**: o handler era importado como
função, mas o bundle exporta `{ fetch }`, e os assets de `dist/client` não eram
servidos por ninguém.

Cache e sessão migraram para o banco: `storage/` é efêmero, e os tokens vivem no
cache — todo rebuild deslogava todos.

---

## Qualidade automatizada

| | |
|---|---|
| **Testes** | 168 no backend (unitário, feature, arquitetura) e 13 no frontend |
| **Arquitetura** | 7 regras hexagonais verificadas por PHPat, incluindo "todo model com `company_id` usa `TenantScoped`" |
| **Análise estática** | PHPStan nível 5, sem baseline e sem `@phpstan-ignore` |
| **Estilo** | Pint, ESLint, Prettier, `tsc --noEmit`, hadolint |
| **Integração** | Script que exercita o caminho real (`:3000`) e falha se o isolamento de throttle regredir |
| **CI** | 6 jobs, validados a partir de clone limpo |

A regra de arquitetura encontrou, na primeira execução, uma violação que
sobreviveu a nove revisões manuais: `DB::transaction` no controller. A correção
levou a orquestração para um caso de uso em `Application` e o mecanismo de
transação para uma porta.

---

## Cotação multi-fonte

O sistema passou a cotar em **todas as fontes disponíveis** — tabelas carregadas
pelo tenant e APIs com credencial — apresentando lado a lado o melhor preço,
prazo e custo-benefício, mais a referência histórica.

As tabelas respondem na hora; as APIs vão para a fila, **um job por
transportadora**, e os resultados aparecem conforme chegam. Transportadora lenta
ou fora do ar não atrasa nem derruba as demais.

Isso obrigou a resolver a pendência mais antiga do projeto: o escopo de tenant
lia do binding de requisição e ficava **inerte no worker**. Virou `TenantContext`
explícito — e a troca revelou duas consultas de autenticação que escapavam do
escopo por acidente.

---

## Integração com transportadoras

Cinco adaptadores: **Braspress, Jadlog, Jamef, Loggi e Rodonaves**. A porta
`CarrierGateway` não mudou em nenhum deles, apesar de serem radicalmente
diferentes:

| | |
|---|---|
| Autenticação | Basic, Bearer cru, e três variantes de OAuth2 |
| Chamadas por cotação | de 1 (Braspress) a 4 em três hosts (Rodonaves) |
| Prazo | em dias, ou como **data prevista** (Jamef) |
| Taxas | só o total, ou seis tributos discriminados (Loggi) |
| Peso cubado | calculado por eles, ou **exigido de nós** (Jadlog) |

Credenciais são por tenant, criptografadas, e **nunca retornam numa resposta**. O
formulário da interface se monta a partir do que cada adaptador declara — campos
exigidos, explicação de cada um e link da documentação.

**Rastreio** ficou separado: `automatico` quando há API, `manual` caso contrário,
definido na contratação e imutável. Em automático, o único input humano é
observação.

---

## Identidade visual e primeiro acesso

Logo aplicado na sidebar, no login, no favicon e no PDF de coleta. O teste do PDF
pegou que o dompdf exige a extensão `gd` para embutir imagem — sem ela, colocar o
logo **quebrava a geração inteira**.

Modo demonstração passou a ser **desligado por padrão**: instalação nova começa
vazia, com apenas o catálogo de transportadoras integráveis e um administrador
criado por `app:create-admin`.
