# Runbook Operacional — InterlinkedLog

Procedimentos operacionais do backend (PostgreSQL 18 em Docker Compose).

## Stack de produção

- `postgres` — PostgreSQL 18 (`postgres:18-alpine`), volume nomeado `postgres-data` em `/var/lib/postgresql`, porta só em `127.0.0.1:5432`, credenciais via `.env` na raiz (`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`; defaults de dev no `docker-compose.yml`).
- `backend` — PHP 8.4 (nginx + php-fpm), roda `migrate` no boot após aguardar o PostgreSQL (retry com backoff no `docker-entrypoint.sh`).
- `worker` — `php artisan queue:work`: cotação nas APIs, rastreio, respostas da IA no chat e webhooks das empresas. Recebe as mesmas `LLM_*` do backend.
- `scheduler` — `php artisan schedule:work`: dispara `tracking:sync` (30 min) e `tracking:alerts` (6 h). Sem ele, o rastreio automático e os alertas de atraso não rodam.
- `frontend` — TanStack Start.

Nenhuma configuração é gravada em `.env` dentro da imagem — tudo vem do ambiente do compose.

**Banco gerenciado** (RDS, Cloud SQL, Supabase...): aponte `DB_HOST`/`DB_PORT`/`DB_*`
para ele e defina `DB_SSLMODE=require`. O compose não repassa `DB_SSLMODE` —
acrescente-o ao `environment` do backend e do worker. O usuário do banco precisa
poder criar a extensão `unaccent` na primeira migration (ou ela já deve existir).
Se a extensão já estiver instalada em outro schema — o Supabase a coloca em
`extensions` —, a migration detecta o schema e a função `immutable_unaccent`
aponta para ele.

O worker precisa da extensão `pcntl` do PHP (já instalada no
`backend/Dockerfile`): sem ela o `queue:work` não aplica o timeout dos jobs, e
um job travado seguraria o worker além do limite declarado (180 s no
`AnswerChatMessageJob`).

### Proxy TLS (VPS)

O compose publica o frontend em `:3000` (HTTP). Em VPS, coloque Caddy ou
nginx na frente e libere só 22/80/443:

- `FRONTEND_BIND=127.0.0.1` — a porta 3000 não fica pública;
- `TRUSTED_PROXY_IPS=172.28.0.1` — IP do proxy visto pelo container (gateway
  da rede do compose); o frontend só repassa `X-Forwarded-For/Proto` de um IP
  listado. Confirme o IP no seu arranjo;
- `APP_URL=https://seu-dominio` — origem do CORS e `HTTP-Referer` do OpenRouter;
- se o proxy **anexar** o próprio IP ao `X-Forwarded-For`, acrescente-o em
  `TRUSTED_PROXIES` no backend (default: só `172.28.0.10`, o frontend).

Exemplo de nginx no host (substitui o XFF; não anexa):

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Se houver CDN/LB antes do nginx, configure `real_ip`/`set_real_ip_from` para
`$remote_addr` continuar sendo o cliente. Com Caddy,
`reverse_proxy 127.0.0.1:3000` já envia os dois headers. O
`server.mjs` substitui `X-Forwarded-*` de cliente direto pelo IP real; sem
TLS, o token Bearer do `localStorage` trafega em claro.

## Subir do zero

```bash
docker compose down -v          # APAGA postgres-data e backend-storage (banco + anexos)
docker compose up --build -d    # PostgreSQL -> backend (aguarda healthcheck) -> worker, frontend
```

## Backup

```bash
./scripts/backup-postgres.sh              # dump com data, em ./backups/ (retenção padrão: 7 dias)
./scripts/backup-postgres.sh 14           # retenção de 14 dias
BACKUP_DIR=/mnt/backups ./scripts/backup-postgres.sh
```

O dump usa `pg_dump -Fc --no-owner` dentro do container `postgres`: formato
custom, já comprimido, consistente sem travar a aplicação (o `pg_dump` lê dentro
de um snapshot) e restaurável tabela a tabela com `pg_restore`. O arquivo é
`backups/interlinkedlog-AAAAMMDD-HHMMSS.dump`; os `.dump` mais antigos que a
retenção são apagados.

O dump é gravado primeiro em `<arquivo>.dump.partial`, conferido com
`pg_restore --list` (que lê o índice do arquivo e falha se ele estiver
truncado) e só então renomeado para `.dump`. Se algo falha no meio — container
parado, disco cheio —, o script sai com erro e apaga o `.partial`: não sobra
arquivo com cara de backup. Com `set -euo pipefail`, o código de saída diferente
de zero é o sinal para o monitoramento do cron.

Os anexos das faturas ficam no volume `backend-storage`
(`/app/storage/app`) e **não** entram no `pg_dump`. Inclua a cópia do volume no
mesmo agendamento, por exemplo com `docker run --rm -v
interlinkedlog_backend-storage:/data -v "$PWD/backups:/backup" alpine tar czf
/backup/anexos-$(date +%Y%m%d).tar.gz -C /data .` (ajuste o nome do volume ao
projeto do compose).

### Agendamento (cron)

```cron
30 2 * * *  cd /caminho/do/repositorio && ./scripts/backup-postgres.sh 7 >> logs/backup.log 2>&1
```

> **Decisões atuais (2026-12-13):** não há expurgo de dados e, por enquanto, o
> backup é apenas local — não há cópia off-site configurada. O dump e o volume
> `backend-storage` continuam disponíveis, mas uma perda da VPS levaria banco e
> anexos. Revisar quando o volume crescer ou quando houver exigência de
> recuperação.

## Restauração

```bash
./scripts/restore-postgres.sh backups/interlinkedlog-20261201-020000.dump
```

Sem o segundo argumento, restaura **no banco da aplicação**. O script faz tudo
na ordem, sem passo manual:

1. valida o arquivo com `pg_restore --list` — antes de mexer em qualquer coisa;
2. restaura num banco temporário (`<banco>__restore`) com `pg_restore
   --no-owner --single-transaction --exit-on-error`, com a aplicação no ar;
3. só se a restauração terminar sem erro: para `backend` e `worker`
   (`docker compose stop`);
4. troca: apaga o banco da aplicação (`dropdb --force`) e renomeia o temporário
   para o nome dele (`ALTER DATABASE ... RENAME`);
5. sobe `backend` e `worker` de novo (`docker compose start`). O boot roda as
   migrations que faltarem.

Recriar o banco, e não só limpar os objetos com `--clean`, é o que torna o
**rollback** seguro: um dump anterior a uma migration nova não deixa para trás
as tabelas dela, e o `migrate` do boot seguinte aplica o que faltar. Voltar a
aplicação para um dump antigo funciona.

**Se a restauração falhar** (passo 2), o banco temporário é apagado e o banco
da aplicação **não é tocado**: a aplicação segue no ar com os dados de antes.
Corrija a causa (dump corrompido, versão do PostgreSQL) e rode de novo.

### Verificação de restauração (não pule — backup não verificado não é backup)

```bash
# 1. Restaura num banco separado (o script o recria do zero: apaga se existir)
./scripts/restore-postgres.sh backups/interlinkedlog-XXX.dump interlinkedlog_restore

# 2. Contagem exata por tabela — rode nos dois bancos e compare
for db in interlinkedlog interlinkedlog_restore; do
  echo "== $db"
  docker compose exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d $db -At -F ' ' -c \"
    SELECT table_name,
           (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name\""
done

# 3. Descarta o banco de validação
docker compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" interlinkedlog_restore'
```

A consulta sugerida no cabeçalho do `restore-postgres.sh`
(`pg_stat_user_tables.n_live_tup`) é mais curta, mas é **estimativa** das
estatísticas — para comparar backup, use a contagem exata acima.

## Migração de uma instalação em MySQL (uma única vez)

Até 2026-12-01 o banco era MySQL 8. O `php artisan db:import-mysql` copia os
dados de uma instalação antiga para o PostgreSQL. O SQLite → MySQL
(`migrate-sqlite-to-mysql.php`) foi removido por obsoleto.

**O que ele faz:**

- lê a origem pela conexão `mysql_legacy` (`LEGACY_DB_HOST`, `LEGACY_DB_PORT`,
  `LEGACY_DB_DATABASE`, `LEGACY_DB_USERNAME`, `LEGACY_DB_PASSWORD`; defaults
  `127.0.0.1`, `3306`, `interlinkedlog`, `interlinked`, vazio);
- copia as 16 tabelas de negócio em ordem de chave estrangeira (pai antes de
  filho), **numa única transação** — ou o PostgreSQL fica com tudo, ou fica como
  estava;
- **exige a origem atualizada:** o MySQL precisa ter a migration
  `2026_09_28_120000_add_tracking_mode_to_contracts` (a última da era MySQL).
  Antes dela havia migrations de **dados** (status `Ativo` → `Ativa`,
  `company_id` nas tabelas de frete) que o PostgreSQL não reaplica. Origem mais
  antiga é recusada — inclusive no `--dry-run` — com o pedido de rodar
  `php artisan migrate` na instalação antiga primeiro;
- copia a interseção de colunas: coluna que só existe no PostgreSQL fica com o
  default da migration;
- converte boolean (`tinyint` 0/1 → `bool`) e põe em maiúsculas as colunas de
  UF (o MySQL comparava `"sp"` e `"SP"` como iguais; o PostgreSQL não);
- unifica as transportadoras duplicadas no cadastro único
  (`CarrierRegistryConsolidator`) e lista as fusões no final. CNPJ inválido
  (o sistema antigo aceitava qualquer texto) vai para `carriers.legacy_cnpj`, o
  cadastro fica sem CNPJ e o comando lista quais foram — alguém precisa
  completá-los na tela;
- confere a contagem de cada tabela antes do commit (descontando as duplicatas
  unificadas); divergência desfaz tudo;
- recusa banco de destino com empresas cadastradas, salvo com `--force` (que
  faz `TRUNCATE ... CASCADE` nas 16 tabelas **e nas do atendimento**,
  `support_conversations`, `support_messages` e `support_ai_turns`, antes de
  copiar — elas não vêm do MySQL, mas contam como "destino com dados"). Sem
  nenhuma empresa, o único dado possível é o catálogo de transportadoras criado
  no boot, que é substituído sem precisar de `--force`.

**O que ele não faz:** cache, sessões e fila não são copiados — todos os
usuários precisam entrar de novo. A tabela `migrations` também não: o esquema
vem das migrations do PostgreSQL.

**Passo a passo:**

```bash
# 0. Backup do MySQL antigo (mysqldump — o backup-mysql.sh saiu do repositório)
#    e anote o APP_KEY dele. Confira que o MySQL tem todas as migrations da
#    época aplicadas (php artisan migrate:status na instalação antiga).

# 1. .env da raiz: POSTGRES_* no lugar de MYSQL_*, e o MESMO APP_KEY da
#    instalação antiga — as credenciais de transportadora vêm criptografadas.

# 2. Sobe a stack nova vazia (sem DEMO_MODE e sem ADMIN_*: com uma empresa
#    criada, o comando recusa a cópia)
docker compose up --build -d

# 3. Confere o que será copiado (só conta linhas na origem)
docker compose exec -e LEGACY_DB_HOST=<host> -e LEGACY_DB_USERNAME=<usuário> \
  -e LEGACY_DB_PASSWORD=<senha> backend php artisan db:import-mysql --dry-run

# 4. Copia. O catálogo das 5 transportadoras integráveis, semeado no boot, é
#    substituído pelo do MySQL.
docker compose exec -e LEGACY_DB_HOST=<host> -e LEGACY_DB_USERNAME=<usuário> \
  -e LEGACY_DB_PASSWORD=<senha> backend php artisan db:import-mysql

# 5. Reinicia o backend: o entrypoint recria o que faltar do catálogo
docker compose restart backend worker
```

O MySQL de origem precisa ser alcançável **de dentro do container** `backend`.
Se ele era o serviço `mysql` deste mesmo compose, o volume antigo continua
existindo (o `docker compose down` sem `-v` não o apaga); dá para subir um MySQL
temporário sobre ele na rede do compose — confira os nomes com
`docker volume ls` e `docker network ls`:

```bash
docker run -d --name mysql-antigo --network interlinkedlog_default \
  -v interlinkedlog_mysql-data:/var/lib/mysql mysql:8
# e use LEGACY_DB_HOST=mysql-antigo com o usuário/senha do .env antigo
# (MYSQL_USER/MYSQL_PASSWORD; os defaults eram interlinked/interlinked).
# Depois da importação: docker rm -f mysql-antigo
```

Se o consolidador encontrar a mesma empresa com tabelas de frete de mesma
vigência em dois cadastros da mesma transportadora, a importação é desfeita com
mensagem — ajuste no MySQL (remova ou renomeie uma das tabelas) e rode de novo.

## Fila e tenant (QUEUE_CONNECTION)

No compose, `QUEUE_CONNECTION=database`: a fila fica no PostgreSQL e é
consumida pelo serviço `worker`. Não há restrição a `sync`. O `TenantScope` lê
o `company_id` da porta `TenantContext`, não do request: em HTTP quem o
preenche é o `TokenAuthMiddleware`; no worker, cada job carrega o `company_id`
no payload e roda com `TenantContext::runAs($companyId, ...)`.

Ao criar um job (ou comando artisan) que toque dados por tenant:

1. O `company_id` **viaja no payload do job** (ex.: `new Job($companyId, ...)`).
2. O `handle()` entra com `TenantContext::runAs()` antes de tocar em models com
   `TenantScoped` — é o padrão de `QuoteCarrierJob` e `AnswerChatMessageJob`.
3. Tudo o que o job precisa do contexto (quem disparou, empresa) vai serializado;
   não há request HTTP no worker.

Com `QUEUE_CONNECTION=sync` (o `backend/.env.example` de quem roda fora do
Docker vem assim), os jobs rodam dentro da requisição — funciona sem worker,
mas a cotação nas APIs e a resposta da IA passam a segurar a resposta HTTP.

## Testes

**Decisão (Fase 4):** o SQLite foi removido da suíte e do default da aplicação. Desde 2026-12-01, `phpunit.xml` e `config/database.php` apontam para **PostgreSQL** (antes, MySQL) — a suíte roda no mesmo banco da aplicação. A conexão `sqlite` permanece no `config/database.php` apenas como utilitário do `test-all.sh`, que usa um build PHP sem driver de servidor e recria o arquivo local com `touch`.

O `interlinkedlog_test` é criado automaticamente na primeira inicialização do volume `postgres-data` (`postgres-init/01-banco-de-testes.sql`). Se faltar: `docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" interlinkedlog_test'`.

```bash
# PRIMÁRIO — container (sem composer install em runtime; imagem com dev deps)
docker compose up -d
docker compose run --rm test            # roda os 371 testes contra interlinkedlog_test

# Local — exige PHP com pdo_pgsql no host e o PostgreSQL do compose de pé
# (porta 127.0.0.1:5432). Na dúvida, use o container acima.
docker compose up -d
php artisan test

# Smoke test HTTP (usa o build PHP sqlite próprio; recria o arquivo local)
./test-all.sh
```

O serviço `test` vive em `profiles: ["test"]` — não sobe com `docker compose up -d`, e o `composer install` (com dependências de desenvolvimento) roda no build da imagem (`Dockerfile`, estágio `dev`).

---

## Primeiro acesso e modo demonstração

Instalação nova começa **vazia**: só o catálogo de transportadoras com adaptador
de API (Braspress, Jadlog, Jamef, Loggi, Rodonaves), que roda sempre porque sem
elas não haveria onde configurar credencial.

Três caminhos, decididos no boot pelo entrypoint quando o banco está vazio:

```bash
# 1. Dados de demonstração — transportadoras com tabela, cotações, contratos
DEMO_MODE=true docker compose up -d

# 2. Só o acesso, sem nenhum dado fictício
ADMIN_COMPANY="Minha Empresa" ADMIN_EMAIL=voce@empresa.com \
  ADMIN_PASSWORD=... docker compose up -d

# 3. Nenhum dos dois: sobe vazio e imprime as instruções.
#    Criar o acesso depois:
docker compose exec backend php artisan app:create-admin \
  --company="Minha Empresa" --email=voce@empresa.com --password=...
```

O `app:create-admin` é idempotente — rodar duas vezes não duplica.

**Re-semear não é possível** num banco já populado: o seed só roda em banco
vazio. Para recarregar a demonstração, `migrate:fresh --seed`.

---

## Fila

A cotação nas APIs, o sincronismo de rastreio, as respostas da IA no chat e os
webhooks das empresas rodam no serviço `worker`
(`php artisan queue:work`, fila no PostgreSQL). Sem ele, as transportadoras
integradas ficam permanentemente em `pendente` na cotação, as conversas ficam
esperando resposta (`awaiting_reply`) e os eventos não chegam ao sistema das
empresas.

| Job | Tentativas | Observação |
|---|---|---|
| `QuoteCarrierJob` | 1 | Um por transportadora integrada; timeout de 30 s |
| `SyncContractTrackingJob` | 2 | Um por contrato automático, disparado pelo `tracking:sync`; timeout de 60 s |
| `AnswerChatMessageJob` | 5, com `maxExceptions` 1 | Timeout próprio de 180 s com `failOnTimeout`. Trava por conversa (`Cache::lock`) para a transcrição não embaralhar: espera 30 s e, ocupada, volta para a fila em 15 s — as novas tentativas são só para isso; qualquer exceção encerra o job (repetir poderia responder, ou contratar, duas vezes). Na fila síncrona, conversa ocupada recebe um aviso para reenviar a mensagem e segue com a IA. Job que roda de novo depois de responder (worker morto) não responde outra vez: a mensagem já está tratada (`needs_reply`). Falha definitiva: se a mensagem ainda esperava resposta, avisa o usuário e passa a conversa para o administrador |
| `DeliverCompanyWebhookJob` | 3 | Nova tentativa em 10 s e 60 s; despachado depois do commit |

```bash
docker compose logs -f worker          # acompanhar
docker compose restart worker          # após mudar código de job
docker compose exec backend php artisan queue:failed   # jobs que falharam
```

O `company_id` viaja no payload de cada job: o worker não tem requisição HTTP,
e é ele que estabelece o tenant via `TenantContext::runAs()`.

**Rastreio automático** é agendado a cada 30 minutos
(`Schedule::command('tracking:sync')`). **Alertas de atraso** rodam a cada 6
horas (`Schedule::command('tracking:alerts')`), com no máximo uma notificação
por contrato a cada 24h. Para disparar à mão:

```bash
docker compose exec backend php artisan tracking:sync
docker compose exec backend php artisan tracking:alerts
```

### Webhook de entrada (transportadora/ERP)

Além de buscar o rastreio nas transportadoras integradas, o InterlinkedLog
recebe eventos por webhook. O admin gera o token em **Atendimento →
Configuração → Webhook de entrada (rastreio)**; ele aparece uma vez e fica
guardado como hash. Gerar outro invalida o anterior.

```bash
curl -X POST https://interlinkedlog.com.br/api/v1/tracking/webhook \
  -H "X-Webhook-Token: <token>" \
  -H "Content-Type: application/json" \
  --data '{
    "contract_id": "<uuid>",
    "events": [{
      "title": "Entregue",
      "date": "2026-12-13",
      "time": "10:30",
      "observation": "opcional",
      "external_id": "evt-1"
    }]
  }'
```

- A contratação pode ser localizada por `contract_id`, `document_number`,
  `nf_number` ou `cte_number`.
- `external_id` é obrigatório e idempotente: o reenvio não duplica nem troca o
  `id` do evento.
- O status só avança (evento atrasado não regride) e contrato cancelado é
  terminal.
- `401` token ausente/inválido; `404` contratação inexistente ou de outra
  empresa; `422` payload inválido; `429` acima de 120 requisições por minuto
  por IP.
- O recebimento é síncrono (não passa pelo `worker`), mas grava evento e
  notificação no PostgreSQL. Não é preciso reiniciar nada depois de gerar o
  token.

### Importação CSV de rastreio

Sem API da transportadora, o Admin pode importar o relatório do portal em
**Rastreamento → Importar CSV**. O arquivo aceita até 2 MB e 1.000 linhas, com
cabeçalho `title`, `date`, `time` e um identificador (`contract_id`,
`document_number`, `nf_number` ou `cte_number`); `observation` e `external_id`
são opcionais. Cada linha vira um evento manual idempotente; o status só avança
e as notificações seguem as regras do evento manual. Só contratos em modo manual
são aceitos. O botão **Modelo CSV** baixa um exemplo.

### Alertas por e-mail

Opcional. O admin define o endereço em **Atendimento → Configuração → Notificações**
e escolhe, por tipo (rastreio, entrega, atraso e comprovante), se ele aparece no
sino e se também vai por e-mail. Deixar o endereço vazio desliga o canal
externo; a matriz do sino continua valendo.

1. Configure o SMTP no `.env` da raiz e recrie backend e worker:

   ```bash
   # .env da raiz
   MAIL_MAILER=smtp
   MAIL_HOST=smtp.exemplo.com.br
   MAIL_PORT=587
   MAIL_USERNAME=alertas@exemplo.com.br
   MAIL_PASSWORD=...
   MAIL_SCHEME=smtp          # smtps para a porta 465
   MAIL_FROM_ADDRESS=no-reply@interlinkedlog.com.br
   MAIL_FROM_NAME=InterlinkedLog

   docker compose up -d backend worker
   ```

2. O envio é assíncrono: o job `SendNotificationEmailJob` roda no `worker`
   (3 tentativas, timeout de 30 s). Sem worker, o e-mail fica na fila.
3. Sem SMTP (`MAIL_MAILER=log`, o padrão), nada sai: a mensagem fica no log do
   worker. Para conferir:

   ```bash
   docker compose exec worker grep -a 'InterlinkedLog]' storage/logs/laravel.log | tail
   ```

4. Falha de SMTP não desfaz a notificação nem o evento: o job tenta de novo e,
   se esgotar, fica em `queue:failed`.

---

## Verificação do fluxo de transportadoras

Além do `integration-check.sh`, que cobre rede e proxy, há uma verificação
focada na integração com transportadoras:

```bash
docker compose up -d
./scripts/carrier-api-check.sh
```

São 21 verificações contra a stack real, em sequência: catálogo e quais têm
adaptador, contrato do endpoint de gateways (todo campo exigido tem explicação
e link de documentação), cadastro de credencial com as regras de validação e de
sigilo, cotação com resultado progressivo, e remoção.

Roda **sem credencial real**: a credencial fictícia faz a transportadora
responder `401`, e o script verifica justamente que isso vira `indisponivel`
sem derrubar a cotação — os resultados de tabela permanecem.

É idempotente: remove ao final tudo o que criou, e limpa credencial deixada por
execução anterior. Exit code diferente de zero quando algo regride.

---

## Atendimento: chat com IA e webhook

Tudo abaixo é opcional: sem nada configurado, o chat (botão **Assistente** no
topo de qualquer tela e tela **Atendimento**) responde pelo assistente por
regras, com as mesmas ferramentas da IA.

### Ligar a IA

1. Crie uma chave gratuita: OpenRouter em https://openrouter.ai/keys (o
   padrão) ou Google AI Studio em https://aistudio.google.com/apikey.
2. Coloque no `.env` da raiz e recrie os containers:

   ```bash
   # .env da raiz
   LLM_API_KEY=sk-or-v1-...
   # LLM_PROVIDER=openrouter     # padrão; gemini para a chave do Google AI Studio
   # LLM_MODEL=                  # vazio = openrouter/free ou gemini-flash-latest
   # LLM_BASE_URL=               # só com LLM_PROVIDER=custom (qualquer API no formato da OpenAI)
   # LLM_COMPANY_CALLS_PER_HOUR=100  # chamadas ao provedor por empresa por hora
   # Reserva opcional: se o principal falhar, ela responde antes das regras.
   # LLM_FALLBACK_PROVIDER=gemini
   # LLM_FALLBACK_API_KEY=AIza...
   # LLM_FALLBACK_MODEL=
   # LLM_FALLBACK_BASE_URL=

   docker compose up -d          # recria backend e worker com as variáveis novas
   ```

   O compose repassa as `LLM_*` ao backend e ao worker — é o worker que chama a
   IA. A chave fica só no servidor: não aparece na tela nem em resposta da API.
   Com principal e reserva, o chat tenta o primeiro e, se ele falhar, o segundo;
   se os dois falharem, responde por regras (ou passa para o administrador se
   alguma ferramenta já foi executada).
3. Em **Atendimento → Configuração** (admin), o card **IA do chat** mostra o
   modelo e o provedor em uso — ou "por regras", sem chave. **Testar IA** faz
   uma chamada curta ao provedor com as mesmas ferramentas do chat e mostra o
   tempo de resposta ou o erro do provedor (chave inválida, modelo inexistente
   ou sem suporte a ferramentas, limite do plano gratuito). No máximo 5 testes
   por minuto por empresa.

Para trocar de provedor ou de modelo, mude as variáveis e recrie os containers
de novo — não há configuração no banco.

### Quando o provedor falha

O usuário não fica sem resposta:

- `429`, `502` ou `503` (os planos gratuitos limitam requisições por minuto):
  até 2 novas tentativas curtas, se couberem no prazo;
- falha **antes** de qualquer ferramenta (chave inválida, rede, modelo fora do
  ar): aquela mensagem é respondida pelas regras (`Chat: provedor de IA falhou`
  no log do worker);
- empresa passou do teto de `LLM_COMPANY_CALLS_PER_HOUR` chamadas na hora:
  tratado como falha do provedor — respondem as regras (`Limite de chamadas à
  IA da empresa nesta hora` no log);
- falha **depois** de uma ferramenta (cotação criada, frete contratado...): a
  conversa passa para o administrador, e a transcrição registra o que já foi
  feito;
- cada resposta tem prazo de 140 s e no máximo 6 chamadas ao modelo (cada
  chamada limitada a `LLM_TIMEOUT`, 60 s); estourou → administrador;
- filtro de conteúdo do provedor → administrador;
- qualquer outra falha no job → administrador, com aviso ao usuário
  (`Chat: falha ao responder` ou `Chat: resposta não gerada` no log).

A conversa que vai para o administrador aparece em **Atendimento → Conversas**,
no filtro **Aguardando admin**. Responder assume a conversa; **Devolver à IA**
a devolve; **Encerrar** fecha. O que o usuário e o administrador trocam entra no
histórico da IA, que tem o contexto quando a conversa volta para ela. Conversa
esperando o administrador não expira; conversa com a IA parada há mais de 24h é
encerrada quando chega a próxima mensagem, que abre outra.

Se o administrador assume enquanto a IA ainda gera a resposta, ela é
descartada — a não ser que uma ferramenta tenha criado algo (cotação ou
contratação): aí a resposta chega, como registro do que foi feito.

```bash
docker compose logs -f worker | grep "Chat:"
```

**Diagnóstico:**

| Sintoma | Onde olhar |
|---|---|
| Configuração mostra "por regras" com a chave no `.env` | Backend não recriado depois de mudar o `.env` (`docker compose up -d`), ou `LLM_API_KEY` vazia; com `custom`, faltam `LLM_BASE_URL` ou `LLM_MODEL` |
| **Testar IA** passa, mas o chat responde por regras | Worker não recriado — sem a chave, ele usa as regras |
| **Testar IA** falha com `401`/`403` | Chave inválida ou de outro provedor (chave do Google AI Studio exige `LLM_PROVIDER=gemini`) |
| **Testar IA** falha com erro de modelo | `LLM_MODEL` inexistente no provedor, ou um modelo que não aceita ferramentas — deixe vazio para usar o padrão |
| **Testar IA** falha com `429` | Limite do plano gratuito do provedor; espere e teste de novo |
| Chat fica em "digitando…" | `worker` parado: com a fila `database`, a resposta só sai por ele. O "digitando…" vem de mensagem do usuário com `needs_reply` numa conversa em `ia`: `SELECT conversation_id, created_at FROM support_messages WHERE needs_reply` (no `psql` do container `postgres`) mostra as que ainda esperam |
| "digitando…" e depois a conversa vai para o administrador | Job falhou ou estourou o timeout — `Chat: resposta não gerada` no log do worker; confira se o worker tem `pcntl` |
| "Ainda estou terminando a resposta anterior…" | Fila síncrona (sem worker) e duas mensagens seguidas: a segunda esperou 30 s pela trava da conversa. A conversa segue com a IA; basta reenviar. Com `QUEUE_CONNECTION=database` e o worker, a mensagem espera na fila |
| Respostas por regras de vez em quando | Provedor falhando antes das ferramentas — `Chat: provedor de IA falhou` no log, com o status devolvido —, ou a empresa passou do teto de `LLM_COMPANY_CALLS_PER_HOUR` na hora |
| A IA responde "Confirmação pendente" ou pergunta de novo antes de contratar | Esperado: a contratação pela IA tem duas etapas, e só acontece na resposta do usuário à pergunta de confirmação. Com outra mensagem entre a pergunta e o "sim", a proposta é registrada de novo e a IA pergunta outra vez |
| Admin recebe `422` "Conversa encerrada" ao responder | O usuário clicou em **Nova conversa** (ou a conversa foi encerrada) antes da resposta; nada foi gravado |
| Usuário recebe "Muitas mensagens seguidas" (`429`) | Limite de 12 mensagens por minuto por usuário (o texto fica no campo para reenviar) |
| Vários usuários atrás do mesmo IP recebem `429` ao mesmo tempo | O limite de 60/min do `throttle:api` é por sessão; o teto de 600/min é por IP. Escritório com muita gente atrás de um endereço pode passar dele — o valor fica no limitador `api` do `AppServiceProvider` |

### Webhook para o sistema da empresa (integração sistêmica)

O admin informa a URL em **Atendimento → Configuração**. Ao salvar, o sistema
gera um segredo `whsec_...`, **mostrado inteiro só nessa hora** — a empresa
precisa guardá-lo para conferir a assinatura `X-InterlinkedLog-Signature`. Para
trocar, use **Gerar novo segredo**. O botão **Enviar teste** envia o evento
`ping` e mostra o status HTTP que o sistema da empresa devolveu.

A URL precisa ser de um **endereço público**: todos os IPs do host públicos,
HTTPS em produção, sem usuário/senha. Endereço interno (rede do compose,
`localhost`, faixas privadas, metadados da nuvem, CGNAT) é recusado ao salvar,
e a checagem se repete a cada envio. O sistema não segue redirecionamento:
endpoint que responde `301`/`302` precisa ser cadastrado já no endereço final.

Eventos `contrato.criado` e `rastreio.atualizado`, entregues pelo worker depois
do commit, com até 3 tentativas (10 s e 60 s). Recusas aparecem no log como
`Webhook da empresa recusou o evento` (status `0` = sem conexão ou host que
passou a resolver para endereço interno); falha inesperada no envio aparece
como `Webhook da empresa: falha no envio`. Formato e assinatura em
[`APISpecification.md`](APISpecification.md).
