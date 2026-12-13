# 06 — Infraestrutura

## Diagrama de Deploy

### Modo Desenvolvimento (padrão)

```mermaid
flowchart TB
    User["Usuário"]

    subgraph dev["Máquina local"]
        direction TB
        Frontend["Frontend SSR<br/><i>TanStack Start + Vite dev · :3000</i>"]
        Backend["Backend API<br/><i>PHP built-in server · :8000</i>"]
        Postgres[("PostgreSQL 18<br/><i>docker compose · 127.0.0.1:5432</i>")]
    end

    User -->|"HTTP :3000"| Frontend
    Frontend -->|"Vite proxy /api → :8000"| Backend
    Backend -->|"PDO pgsql"| Postgres

    classDef person fill:#0b3d91,stroke:#072a66,color:#fff;
    classDef app fill:#1168bd,stroke:#0b3d91,color:#fff;
    classDef db fill:#2f6f4f,stroke:#1d4731,color:#fff;
    class User person;
    class Frontend,Backend app;
    class Postgres db;
```

### Modo Docker

```mermaid
flowchart TB
    User["Usuário"]

    subgraph docker["Docker Compose"]
        direction TB
        Frontend["frontend<br/><i>SSR de produção · :3000</i>"]
        Backend["backend<br/><i>PHP 8.4 Alpine · nginx + php-fpm · :8000 (sem porta no host)</i>"]
        Worker["worker<br/><i>queue:work</i>"]
        Postgres["postgres<br/><i>PostgreSQL 18 · 127.0.0.1:5432</i>"]
        Volume[("postgres-data<br/><i>Volume Docker<br/>/var/lib/postgresql</i>")]
    end

    User -->|"HTTPS via proxy TLS → :3000"| Frontend
    Frontend -->|"proxy /api/* → :8000"| Backend
    Backend -->|"PDO pgsql (rede compose)"| Postgres
    Worker -->|"PDO pgsql (fila no banco)"| Postgres
    Postgres -->|"Persistência"| Volume

    classDef person fill:#0b3d91,stroke:#072a66,color:#fff;
    classDef app fill:#1168bd,stroke:#0b3d91,color:#fff;
    classDef db fill:#2f6f4f,stroke:#1d4731,color:#fff;
    class User person;
    class Frontend,Backend,Worker app;
    class Postgres,Volume db;
```

---

## Docker Compose (`docker-compose.yml`)

| Serviço | Imagem | Porta host | Porta container | Descrição |
|---------|--------|-----------|----------------|-----------|
| `postgres` | `postgres:18-alpine` | `127.0.0.1:5432` | 5432 | Banco de dados (volume `postgres-data`) — porta só na interface local |
| `backend` | `./backend` (PHP 8.4 Alpine) | — | 8000 | nginx + php-fpm; volume `backend-storage` em `/app/storage/app` (anexos de faturas) |
| `worker` | `./backend` | — | — | Fila: cotação nas APIs, sincronismo de rastreio, resposta da IA no chat, webhooks da empresa e envio de e-mail dos alertas |
| `scheduler` | `./backend` | — | — | `php artisan schedule:work`: `tracking:sync` a cada 30 min e `tracking:alerts` a cada 6 h |
| `frontend` | `.` (Bun Alpine) | `${FRONTEND_BIND:-0.0.0.0}:3000` | 3000 | SSR de produção + proxy de `/api/*`; em VPS use `FRONTEND_BIND=127.0.0.1` atrás do proxy TLS |
| `test` | `./backend` (target `dev`) | — | — | Só sob `--profile test`; não sobe com `up -d` |

> **O backend não expõe porta.** Ele é alcançado apenas pelo proxy do frontend —
> decisão tomada junto com o `trustProxies`: publicar `8080` permitiria forjar
> `X-Forwarded-For` e escapar do rate limiting.

> **O `worker` é obrigatório** para a cotação via API e para o chat com IA.
> Sem ele os jobs ficam na fila: as transportadoras integradas nunca saem de
> `pendente`, o chat não responde (a conversa fica em `awaiting_reply`) e os
> webhooks da empresa não saem. Ele roda `queue:work --tries=1 --timeout=60`;
> o `AnswerChatMessageJob` declara o próprio timeout (180 s, com
> `failOnTimeout`) e as próprias tentativas (5, só para esperar a trava da
> conversa; `maxExceptions` 1), e o `DeliverCompanyWebhookJob` as próprias 3
> tentativas. O timeout só é aplicado com a extensão `pcntl`, instalada no
> `backend/Dockerfile`.

O `postgres` é inicializado com `POSTGRES_INITDB_ARGS=--encoding=UTF8
--locale=C.UTF-8`: banco em UTF-8 com collation neutra — a comparação sem
acento fica a cargo da extensão `unaccent` (migration própria), não da
collation.

### Healthchecks

```yaml
# postgres — aguardado pelo backend (depends_on: condition: service_healthy)
healthcheck:
  test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U $$POSTGRES_USER -d $$POSTGRES_DB"]
  interval: 5s
  timeout: 5s
  retries: 20
  start_period: 20s

# backend — aguardado pelo frontend (depends_on: condition: service_healthy)
healthcheck:
  test: curl -sf http://localhost:8000/up || exit 1
  interval: 10s
  timeout: 5s
  retries: 5
  start_period: 30s
```

O `-h 127.0.0.1` força o teste por TCP: pelo socket, o servidor temporário que
o initdb sobe na primeira inicialização já responde "pronto" antes de o banco
estar de fato disponível na rede, e o backend subia cedo demais.

O backend ainda espera o PostgreSQL com retry/backoff no `docker-entrypoint.sh`
(30 tentativas × 2s, abrindo uma conexão PDO `pgsql`) antes de rodar `migrate`,
além do healthcheck do compose.

### Volumes

```yaml
volumes:
  postgres-data:     # Montado em /var/lib/postgresql
  backend-storage:   # Montado em /app/storage/app (anexos de faturas)
```

A partir da imagem 18 o volume é `/var/lib/postgresql`, não mais
`/var/lib/postgresql/data`: o `PGDATA` fica num subdiretório por versão, o que
facilita o `pg_upgrade`.

O `backend-storage` guarda os anexos das faturas (PDF/XML/imagem). O
`pg_dump` do PostgreSQL **não** inclui esses arquivos; copie o volume à parte
no backup.

O `postgres-init/` é montado em `/docker-entrypoint-initdb.d` (somente
leitura). O `01-banco-de-testes.sql` roda só na primeira inicialização do
volume e cria o banco de teste `interlinkedlog_test` (usado pela suíte PHPUnit).

---

## Dockerfiles

### Backend (`backend/Dockerfile`)

```dockerfile
# Base fixada por digest (Alpine 3.24.1)
FROM php:8.4-fpm-alpine@sha256:... AS base

RUN apk add --no-cache nginx=1.30.8-r0 sqlite-dev=3.53.4-r0 curl=8.21.0-r0 \
        libpng-dev=1.6.59-r0 libpq-dev=18.7-r0 \
    && docker-php-ext-install pdo pdo_sqlite pdo_mysql pdo_pgsql gd pcntl

WORKDIR /app
COPY nginx.conf /etc/nginx/http.d/default.conf
COPY . .

RUN curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer \
    && composer config --global policy.advisories.block false \
    && composer install --no-dev --no-interaction --optimize-autoloader

EXPOSE 8000
CMD ["sh", "docker-entrypoint.sh"]

# Estágio usado pelo serviço test: inclui dependências de desenvolvimento
FROM base AS dev
RUN composer install --no-interaction --optimize-autoloader
```

(trecho resumido — o arquivo completo também prepara `storage/` e o log do php-fpm)

- Usa `php:8.4-fpm-alpine` **fixada por digest**, com nginx na mesma imagem
- Instala `pdo_pgsql` (com `libpq-dev`) — o banco da aplicação; `pdo_mysql` fica
  **só** para o `php artisan db:import-mysql`; `pdo_sqlite` para o `test-all.sh`;
  `gd` porque o dompdf precisa dele para embutir o logo no PDF; `pcntl` porque,
  sem ele, o `queue:work` do worker não aplica o timeout dos jobs
- **Pins de versão do `apk`:** combinam com o digest da base. Quando o
  repositório Alpine retira uma versão, o build quebra — foi o que aconteceu
  antes desta revisão, e os pins foram atualizados. Atualizar digest e pins é
  ato deliberado, junto
- **Não grava `.env` na imagem** — toda a configuração vem do ambiente do compose
- `docker-entrypoint.sh` aborta em produção com a chave pública, espera o
  PostgreSQL (retry/backoff), roda `migrate --force`, garante o catálogo de
  transportadoras integráveis, semeia apenas com o banco vazio (checagem de
  `companies`) e sobe php-fpm + nginx

### Frontend (`Dockerfile`)

```dockerfile
FROM node:22-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install
COPY . .

EXPOSE 3000
CMD npm run dev -- --host 0.0.0.0
```

---

## Scripts de operação

### `start.sh` — Subir ambiente de desenvolvimento

1. Libera portas :8000 e :3000 (mata processos existentes)
2. Executa seed do banco (`php artisan app:seed`)
3. Inicia PHP built-in server em `127.0.0.1:8000` (background, PID salvo em `.pids/backend.pid`)
4. Detecta bun ou npm e inicia frontend em `:3000` (background, PID salvo em `.pids/frontend.pid`)
5. Aguarda 5 segundos e exibe URLs de acesso

```bash
./start.sh
# Frontend: http://localhost:3000
# Backend:  http://localhost:8000/api/v1
# Login:    admin@interlinked.io / admin123
```

### `stop.sh` — Parar ambiente

```bash
./stop.sh    # Lê .pids/*.pid e mata os processos
```

### `docker-start.sh` — Subir via Docker Compose

```bash
./docker-start.sh    # docker compose up --build -d
```

### `docker-stop.sh` — Parar Docker

```bash
./docker-stop.sh    # docker compose down
```

### `test-all.sh` — Suite de testes (30 cenários curl)

```bash
./test-all.sh
# Executa 30 testes cobrindo todo o fluxo da API (usa um build PHP com
# pdo_sqlite e um database.sqlite descartável — a aplicação roda em PostgreSQL)
```

### `scripts/backup-postgres.sh` e `scripts/restore-postgres.sh`

```bash
./scripts/backup-postgres.sh [dias]                          # pg_dump -Fc → .partial, valida com pg_restore --list, renomeia para backups/interlinkedlog-AAAAMMDD-HHMMSS.dump
./scripts/restore-postgres.sh backups/<arquivo>.dump [banco] # valida, restaura num banco temporário (--single-transaction --exit-on-error) e só então troca pelo de destino
```

Os dois rodam dentro do container `postgres` (`docker compose exec`). Sem o
segundo argumento, o restore para `backend` e `worker`, recria o banco da
aplicação e sobe os dois de volta (o boot aplica as migrations que faltarem);
com ele, recria do zero o banco informado. Uso e verificação no
OperationsRunbook.

---

## Logs

| Componente | Arquivo | Conteúdo |
|-----------|---------|----------|
| Backend (stdout) | `logs/backend.log` | Logs do PHP built-in server + Laravel |
| Frontend (stdout) | `logs/frontend.log` | Logs do Vite / TanStack Start |
| Laravel interno | `backend/storage/logs/laravel.log` | Logs de aplicação (stack/single) |

```bash
# Ver logs em tempo real
tail -f logs/backend.log
tail -f logs/frontend.log
tail -f backend/storage/logs/laravel.log
```

---

## Variáveis de Ambiente

### Banco (`.env` raiz → serviço `postgres`)

| Variável | Default | Descrição |
|----------|---------|-----------|
| `POSTGRES_DB` | `interlinkedlog` | Banco da aplicação (vira `DB_DATABASE` no backend e no worker) |
| `POSTGRES_USER` | `interlinked` | Usuário (vira `DB_USERNAME`) |
| `POSTGRES_PASSWORD` | `interlinked` | Senha (vira `DB_PASSWORD`) — **troque em produção** |

Substituem os antigos `MYSQL_*`; um `.env` de instalação anterior precisa ser
atualizado.

### Backend (variáveis do compose)

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `APP_KEY` | Sim (default no compose) | Chave de criptografia Laravel (32 bytes base64). Também cifra credenciais de transportadora e o segredo do webhook |
| `APP_ENV` | Não (default: `production`) | Sobrescreva com `local` para dev |
| `APP_DEBUG` | Não (default: `false`) | Exibir stack traces em erros |
| `APP_URL` | Não (default: `http://localhost:3000`) | Endereço público (origem do CORS). Com o OpenRouter, vai no cabeçalho `HTTP-Referer` (identifica o app no painel dele). O compose repassa ao backend e ao worker |
| `FRONTEND_BIND` | Não (default: `0.0.0.0`) | Interface em que a porta 3000 é publicada. Use `127.0.0.1` com proxy TLS no host |
| `TRUSTED_PROXY_IPS` | Não (default: vazio) | IP(s) exatos do proxy TLS que podem enviar `X-Forwarded-For/Proto` ao frontend. Vazio = cliente direto; o `server.mjs` substitui os headers pelo IP real |
| `TRUSTED_PROXIES` | Não (default: `172.28.0.10`) | IPs/CIDRs confiáveis pelo backend. Inclua o proxy externo somente se ele aparecer no `X-Forwarded-For` |
| `CORS_ALLOWED_ORIGINS` | Não (default: `APP_URL`) | Origens extras de CORS, separadas por vírgula |
| `DB_CONNECTION` | Não (compose: `pgsql`) | Driver de banco da aplicação |
| `DB_HOST` / `DB_PORT` | Não | `postgres` / `5432` na rede do compose |
| `DB_DATABASE` / `DB_USERNAME` / `DB_PASSWORD` | Não | Vêm de `POSTGRES_*` no `.env` raiz (defaults de dev) |
| `DB_SSLMODE` | Não (default: `prefer`) | `require` em banco gerenciado. Lido pelo `config/database.php`; **o compose não repassa** — acrescente ao `environment` do backend e do worker se precisar |
| `CACHE_STORE` / `SESSION_DRIVER` | Não (compose: `database`) | Cache e sessão no PostgreSQL |
| `QUEUE_CONNECTION` | Não (compose: `database`) | Fila no PostgreSQL, consumida pelo `worker` |
| `DB_QUEUE_RETRY_AFTER` | Não (compose: `240`) | Segundos até a fila reentregar um job sem confirmação. Precisa ser maior que o timeout do `AnswerChatMessageJob` (180s), senão um segundo worker pega o job em andamento e a resposta sai duas vezes |
| `BCRYPT_ROUNDS` | Não (default: `12`) | Rounds do bcrypt para senhas |
| `LOG_CHANNEL` | Não (default: `stack`) | Canal de log do Laravel |
| `LOG_LEVEL` | Não (default: `debug`) | Nível mínimo de log |
| `DEMO_MODE` | Não (default: `false`) | Popula dados fictícios no primeiro boot |
| `ADMIN_COMPANY` / `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Não | Primeiro acesso sem modo demo |

### Chat com IA

Bloco `llm` do `config/services.php`. Qualquer API no formato da OpenAI
(`/chat/completions` com `tools`) serve; trocar de provedor é trocar variável,
não código.

| Variável | Backend | Worker | Default | Descrição |
|----------|:-:|:-:|---------|-----------|
| `LLM_PROVIDER` | ✅ | ✅ | `openrouter` | `openrouter`, `gemini` (Google AI Studio) ou `custom` |
| `LLM_API_KEY` | ✅ | ✅ | — | Liga a IA. Sem ela, responde o assistente por regras. Fica só no servidor: nunca aparece em resposta da API |
| `LLM_MODEL` | ✅ | ✅ | vazio | Vazio = padrão do provedor: `openrouter/free` (o roteador gratuito do OpenRouter, que escolhe um modelo gratuito com suporte a ferramentas) ou `gemini-flash-latest`. Obrigatório com `custom` |
| `LLM_BASE_URL` | ✅ | ✅ | vazio | Só com `custom`. Os provedores conhecidos já usam `https://openrouter.ai/api/v1` e `https://generativelanguage.googleapis.com/v1beta/openai` |
| `LLM_TIMEOUT` | ✅ | ✅ | `60` | Segundos por chamada ao provedor. Cada chamada recebe também só o que sobra do prazo de 140 s da resposta inteira |
| `LLM_COMPANY_CALLS_PER_HOUR` | ✅ | ✅ | `100` | Chamadas ao provedor por empresa por hora (`services.llm.company_calls_per_hour`). A chave é uma só para a plataforma: sem o teto, uma empresa esgotaria a cota de todas. Acima dele, aquela empresa é atendida pelo assistente por regras até a janela de uma hora passar |
| `LLM_FALLBACK_PROVIDER` | ✅ | ✅ | vazio | Provedor de reserva (`gemini`, `openrouter` ou `custom`). Só entra com a chave |
| `LLM_FALLBACK_API_KEY` | ✅ | ✅ | vazio | Chave da reserva. Sem provider e chave, não há failover |
| `LLM_FALLBACK_MODEL` / `LLM_FALLBACK_BASE_URL` | ✅ | ✅ | vazio | Opcionais; vazio usa o padrão do provedor de reserva |

Com principal e reserva configurados, cada chamada tenta o principal e, se ele
falhar (rede, limite, 5xx, chave), tenta a reserva antes de o chat cair nas
regras. O prazo é dividido entre os provedores para a reserva ainda ter tempo.

Chave gratuita: OpenRouter em https://openrouter.ai/keys; Google AI Studio em
https://aistudio.google.com/apikey (com `LLM_PROVIDER=gemini`).

O worker precisa das mesmas variáveis: é ele que chama a IA. O backend as usa
para mostrar o motor em Atendimento → Configuração e para o **Testar IA**.

### Alertas por e-mail

Bloco `mail` do `config/mail.php`. Sem `MAIL_MAILER=smtp`, o e-mail fica no log
(não é enviado), então o recurso é opcional e não quebra a operação.

| Variável | Backend | Worker | Default | Descrição |
|----------|:-:|:-:|---------|-----------|
| `MAIL_MAILER` | ✅ | ✅ | `log` | `log` grava no log; `smtp` envia de verdade |
| `MAIL_HOST` / `MAIL_PORT` | ✅ | ✅ | vazio / `587` | Servidor SMTP |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | ✅ | ✅ | vazio | Credenciais do SMTP |
| `MAIL_SCHEME` | ✅ | ✅ | `smtp` | `smtps` para a porta 465 |
| `MAIL_FROM_ADDRESS` / `MAIL_FROM_NAME` | ✅ | ✅ | `no-reply@interlinkedlog.com.br` / `InterlinkedLog` | Remetente |

O endereço de destino é por empresa (`companies.notification_email`), definido
pelo Admin em Atendimento → Configuração. O envio é feito pelo job
`SendNotificationEmailJob` no `worker`.

### Importação de instalação antiga (`db:import-mysql`)

Conexão `mysql_legacy`, usada só pelo comando — passe com
`docker compose exec -e ...`:

| Variável | Default |
|----------|---------|
| `LEGACY_DB_HOST` | `127.0.0.1` |
| `LEGACY_DB_PORT` | `3306` |
| `LEGACY_DB_DATABASE` | `interlinkedlog` |
| `LEGACY_DB_USERNAME` | `interlinked` |
| `LEGACY_DB_PASSWORD` | vazio |

### Frontend (`.env` raiz)

| Variável | Descrição |
|----------|-----------|
| `VITE_API_URL` | URL interna do backend no proxy do `server.mjs` (compose: `http://backend:8000`) |

---

## Proxy Vite (desenvolvimento)

Em desenvolvimento, o Vite proxy redireciona `/api` → `http://localhost:8000`:

```typescript
// vite.config.ts
server: {
  proxy: {
    "/api": "http://localhost:8000"
  }
}
```

Em produção Docker, o `server.mjs` (imagem do frontend) faz o proxy de `/api/*`
para `http://backend:8000` (variável `VITE_API_URL` do compose) e serve o
build SSR; não há Vite dev server em produção. Em VPS, coloque um proxy TLS
na frente de `127.0.0.1:3000` e configure `FRONTEND_BIND`/`TRUSTED_PROXY_IPS`
(ver README e `OperationsRunbook.md`).

---

## Health Check

| Endpoint | Descrição |
|----------|-----------|
| `GET /up` | Endpoint padrão do Laravel — retorna 200 se o processo está vivo |

```bash
curl http://localhost:8000/up
# 200 OK
```

---

## Dependências de Sistema

| Componente | Versão | Tipo |
|------------|--------|------|
| PHP | 8.4 com `pdo_pgsql`, `gd`, `mbstring` e `pcntl` | Runtime backend. `gd` é exigido pelo dompdf para embutir o logo no PDF; `pcntl`, pelo timeout de job do worker. `pdo_mysql` só para `db:import-mysql` |
| PostgreSQL | 18 | Banco de dados (container `postgres:18-alpine`), com a extensão `unaccent` (já incluída na imagem oficial; fora dela, instale os módulos `contrib`). Se ela já existe em outro schema, como o `extensions` do Supabase, a migration usa esse schema |
| Composer | 2.x | Gerenciador de dependências PHP |
| Node.js | 22+ | Runtime frontend |
| Bun | 1.x (ou npm) | Gerenciador de pacotes frontend |
| Docker | 24+ | Deploy em container (opcional) |
