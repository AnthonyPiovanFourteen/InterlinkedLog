# 07 — Desenvolvimento

## Setup Local

### Pré-requisitos

- PHP 8.2+ com extensão `pdo_pgsql`
- Composer 2.x
- Node.js 22+
- Bun 1.x (ou npm/yarn)
- PostgreSQL 18 (o mais simples: `docker compose up -d postgres`, que publica a porta só em `127.0.0.1:5432`)

### Passo a passo

```bash
# 1. Clone o repositório
git clone <repo-url>
cd InterlinkedLog

# 2. Suba o PostgreSQL (banco interlinkedlog + interlinkedlog_test)
docker compose up -d postgres

# 3. Instale dependências do backend
cd backend
composer install

# 4. Configure o .env do backend (DB_CONNECTION=pgsql, porta 5432)
cp .env.example .env
php artisan key:generate

# 5. Aplique as migrations e popule os dados de demonstração
php artisan migrate
DEMO_MODE=true php artisan app:seed
# → Email: admin@interlinked.io  Senha: admin123

# 6. Instale dependências do frontend
cd ..
bun install        # ou: npm install

# 7. Suba tudo de uma vez (recomendado)
./start.sh
# Frontend: http://localhost:3000
# Backend:  http://localhost:8000/api/v1
```

---

## Usando Docker

```bash
# Subir com Docker Compose
./docker-start.sh
# ou: docker compose up --build -d

# Parar
./docker-stop.sh
# ou: docker compose down
```

---

## Comandos do dia a dia

```bash
# ===== BACKEND =====

# Subir servidor dev
cd backend
php -S 127.0.0.1:8000 -t public

# Ou via script completo (seed + backend + frontend)
./start.sh

# Parar tudo
./stop.sh

# Rodar migrations
php artisan migrate

# Seed com dados iniciais (apaga tudo e recria)
php artisan app:seed

# Rodar testes PHP (PHPUnit — exige o PostgreSQL do docker de pé)
cd backend
php artisan test

# Ver rotas registradas
php artisan route:list

# Limpar caches
php artisan cache:clear
php artisan config:clear
php artisan route:clear

# ===== FRONTEND =====

# Dev server com hot reload
bun run dev       # ou: npm run dev

# Build de produção
bun run build     # ou: npm run build

# Linting
bun run lint

# Formatação
bun run format

# ===== TESTES DE API =====

# 30 testes automatizados via curl (requer sistema rodando)
./test-all.sh
```

---

## Convenções de Código

### Backend (PHP / Laravel)

| Elemento | Convenção | Exemplo |
|----------|-----------|---------|
| Arquivos | PascalCase | `QuotationController.php`, `EloquentCarrierRepository.php` |
| Classes | PascalCase | `QuotationEngine`, `TokenAuthService` |
| Métodos | camelCase | `findByCompany()`, `validateToken()` |
| Variáveis | camelCase | `$companyId`, `$freightTable` |
| Constantes | UPPER_SNAKE | `PASSWORD_BCRYPT` |
| Namespaces | PSR-4 | `App\Domain\Repositories\CarrierRepository` |

#### Domain Entities

Todas as entidades são **DTOs imutáveis** com `public readonly`:

```php
class Quotation
{
    public function __construct(
        public readonly string $id,
        public readonly string $companyId,
        public readonly string $nfNumber,
        // ...
    ) {}
}
```

- Sem setters
- Sem lógica de negócio
- Sem dependência de framework
- Use `named arguments` nos construtores com muitos parâmetros

#### Repository Interfaces (Domain Ports)

```php
// Domain/Repositories/QuotationRepository.php
interface QuotationRepository
{
    public function findByCompany(string $companyId): array;
    public function findById(string $id): ?Quotation;
    public function save(Quotation $quotation): void;
}
```

#### Implementações Eloquent (Infrastructure)

```php
// Infrastructure/Repositories/Eloquent/EloquentQuotationRepository.php
class EloquentQuotationRepository implements QuotationRepository
{
    public function findByCompany(string $companyId): array
    {
        return QuotationModel::where('company_id', $companyId)
            ->orderByDesc('created_at')
            ->get()
            ->map(fn($m) => $this->toEntity($m))
            ->all();
    }
}
```

#### Use Cases

```php
class LoginUserUseCase
{
    public function __construct(private AuthService $authService) {}

    public function execute(string $email, string $password): ?array
    {
        return $this->authService->login($email, $password);
    }
}
```

#### Banco (PostgreSQL)

O MySQL fazia algumas coisas por conta própria; no PostgreSQL elas são
explícitas, e esquecê-las não quebra teste nenhum à primeira vista — só muda o
comportamento:

- **Texto sem acento nem caixa:** use `App\Infrastructure\Persistence\TextMatch`
  (`equals` para igualdade, `contains` para busca por trecho), não
  `where(..., 'like', ...)`. No PostgreSQL o `LIKE` diferencia acento e caixa.
- **E-mail:** compare `lower(email)`; o índice único é `users_email_lower_unique`.
- **UUID:** ids no corpo da requisição levam a regra `uuid` no `Validator`
  (malformado → 422, não 500). Parâmetro de rota novo com id entra no
  `Route::patterns` do `AppServiceProvider` (malformado → 404 no roteador).
- **Boolean** é boolean: não grave `0`/`1` em coluna booleana por query builder.
- **Violação de integridade:** confira a classe SQLSTATE `23` (o PostgreSQL
  devolve `23503` para FK e `23502` para NOT NULL), não um código do MySQL.
- **Índices funcionais e parciais** (`lower(email)`, `substr(cnpj, 1, 10)`, `WHERE
  cnpj = ''`) vão em `DB::statement` dentro da migration, protegidos por
  `DB::getDriverName() === 'pgsql'` quando não fizerem sentido no SQLite do
  `test-all.sh`. Para inspecioná-los em teste, `Schema::getIndexes()`.

#### CNPJ

- CNPJ passa por `App\Domain\Entities\Cnpj` (`isValid`, `format`, `normalize`):
  aceita o formato alfanumérico da Receita e grava com máscara canônica. A
  identidade da transportadora é a raiz do CNPJ **válido** — veja
  `CarrierRepository::findDuplicate` e `findIncompleteMatch`. CNPJ inválido
  herdado fica em `carriers.legacy_cnpj` e nunca entra em comparação.
- Escrita concorrente no cadastro global: prefira atualização condicional
  (`claimCnpj`: `UPDATE ... WHERE cnpj = ''`) e deixe o índice único decidir
  (`23505` → `CarrierAlreadyRegisteredException` → `409`), em vez de
  "consultar e depois gravar".

### Frontend (TypeScript / React)

| Elemento | Convenção | Exemplo |
|----------|-----------|---------|
| Arquivos de rota | kebab-case | `cotacoes.nova.tsx`, `__root.tsx` |
| Componentes | PascalCase | `AppSidebar.tsx`, `StatusBadge.tsx` |
| Hooks | camelCase com prefixo `use-` | `use-auth.tsx` |
| Constantes | UPPER_SNAKE | `API_BASE` |
| Tipos/interfaces | PascalCase | `AuthUser`, `QuotationResult` |

#### Componentes de rota (TanStack Router)

```typescript
// src/routes/cotacoes.index.tsx
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/cotacoes/")({
  component: CotacoesPage,
});

function CotacoesPage() {
  const { data } = useQuery({ queryKey: ["quotations"], queryFn: ... });
  return <div>...</div>;
}
```

#### Chamadas de API

```typescript
import { api } from "@/lib/api";

// GET
const data = await api.get<Quotation[]>("/quotations");

// POST JSON
const result = await api.post<Quotation>("/quotations", { nf_number: "001", ... });

// POST FormData (upload)
const fd = new FormData();
fd.append("file", xmlFile);
const parsed = await api.post<ParsedNFe>("/quotations/parse-xml", fd);
```

---

## Como adicionar uma nova funcionalidade

### 1. Criar a entidade (Domain)

```php
// backend/app/Domain/Entities/MinhaEntidade.php
class MinhaEntidade
{
    public function __construct(
        public readonly string $id,
        public readonly string $companyId,
        // ...
    ) {}
}
```

### 2. Criar a interface de repositório (Domain Port)

```php
// backend/app/Domain/Repositories/MinhaEntidadeRepository.php
interface MinhaEntidadeRepository
{
    public function findByCompany(string $companyId): array;
    public function save(MinhaEntidade $entity): void;
}
```

### 3. Criar o Eloquent Model

```php
// backend/app/Models/MinhaEntidade.php
class MinhaEntidade extends Model
{
    protected $table = 'minhas_entidades';
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = ['id', 'company_id', ...];
}
```

### 4. Criar a migration

```bash
cd backend
php artisan make:migration create_minhas_entidades_table
# Edite a migration em database/migrations/
php artisan migrate
```

### 5. Implementar o repositório (Infrastructure)

```php
// backend/app/Infrastructure/Repositories/Eloquent/EloquentMinhaEntidadeRepository.php
class EloquentMinhaEntidadeRepository implements MinhaEntidadeRepository
{
    public function findByCompany(string $companyId): array { ... }
    public function save(MinhaEntidade $entity): void { ... }
}
```

### 6. Registrar no Service Provider

```php
// backend/app/Providers/AppServiceProvider.php
$this->app->bind(MinhaEntidadeRepository::class, EloquentMinhaEntidadeRepository::class);
```

### 7. Criar o Controller

```php
// backend/app/Http/Controllers/Api/MinhaEntidadeController.php
class MinhaEntidadeController extends Controller
{
    public function __construct(private MinhaEntidadeRepository $repo) {}

    public function index(Request $request): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        return response()->json($this->repo->findByCompany($companyId));
    }
}
```

### 8. Registrar a rota

```php
// backend/routes/api.php
Route::apiResource('minhas-entidades', MinhaEntidadeController::class);
```

O `apiResource` gera um parâmetro com o singular do recurso (confira o nome em
`php artisan route:list`) — acrescente-o ao `Route::patterns` do
`AppServiceProvider` para que id malformado dê 404 no roteador, e não erro
`22P02` no PostgreSQL.

### 9. Criar a rota no frontend

```typescript
// src/routes/minhas-entidades.tsx
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const Route = createFileRoute("/minhas-entidades")({
  component: MinhasEntidadesPage,
});

function MinhasEntidadesPage() {
  const { data } = useQuery({
    queryKey: ["minhas-entidades"],
    queryFn: () => api.get("/minhas-entidades"),
  });
  return <div>...</div>;
}
```

---

## Chat com IA em desenvolvimento

Não precisa de conta em provedor nenhum:

- **Sem `LLM_API_KEY`**, o `AppServiceProvider` liga o
  `RuleBasedSupportAssistant`, que entende palavras-chave (rastreio pelo número
  da NF ou da SC, `cotar 17500-000 para 86020-000, 30 kg, R$ 2.500,00`,
  `contratar 1`, `em andamento`, `atendente`) e usa a mesma `SupportToolbox` da
  IA. Teste pelo botão **Assistente** no topo ou pela tela **Atendimento**.
- **Com IA de verdade**, uma chave gratuita basta: `LLM_API_KEY` do OpenRouter
  (https://openrouter.ai/keys) ou, com `LLM_PROVIDER=gemini`, do Google AI Studio
  (https://aistudio.google.com/apikey). Fora do Docker, no `backend/.env`; no
  compose, no `.env` da raiz. Confira em **Atendimento → Configuração → Testar
  IA**. `LLM_PROVIDER=custom` com `LLM_BASE_URL` e `LLM_MODEL` aponta para
  qualquer API no formato da OpenAI (um servidor local, por exemplo).
- As respostas saem na fila. No compose, `QUEUE_CONNECTION=database` e quem
  processa é o `worker`: os jobs carregam o `company_id` no payload e entram com
  `TenantContext::runAs()`. O `backend/.env.example` (fora do Docker) vem com
  `sync` — os jobs rodam dentro da requisição, sem worker, e o chat já devolve
  a resposta no `POST`. Na fila síncrona, se a conversa estiver ocupada com
  outra resposta, o usuário recebe um aviso para reenviar a mensagem, e a
  conversa segue com a IA.

Ferramenta nova para o assistente: defina-a em `SupportToolbox::definitions()`
(nome, descrição e parâmetros em JSON Schema — a mesma definição vai para a IA
e para o **Testar IA**), implemente em `run()` e decida ali — **não no prompt** —
o que ela pode fazer. O `run()` já confere, a cada chamada, que o usuário da
conversa existe, é da empresa e está ativo (`assertActiveMember`); a ferramenta
trabalha só com o `companyId` da conversa, nunca com um id vindo do modelo sem
conferir a empresa (veja `contract()`, que recusa cotação de outra empresa).
Ação com efeito exige confirmação conferida no servidor, não só um parâmetro
que o modelo preenche: o `contratar_frete` pede `usuario_confirmou` e ainda só
contrata na resposta do usuário à pergunta de confirmação (duas etapas, em
`contract()`). Número e CEP vindos do modelo passam por `number()` e `cep()`,
que recusam formato ambíguo ("2.500,00") em vez de adivinhar, e id que não é
uuid nem chega ao banco. Erro de negócio sai como
`DomainException` (o modelo recebe `{"erro": "<mensagem>"}`); qualquer outra
exceção vira erro genérico, sem detalhe interno. Se as regras também devem
usá-la, acrescente o padrão de palavra-chave no `RuleBasedSupportAssistant`.

Conversa e status: grave com `changeStatus` (condicional ao status de origem) e
recalcule a espera com `refreshAwaiting` (deriva `awaiting_reply` das
mensagens com `needs_reply`, num único `UPDATE`), nunca regravando a conversa
inteira a partir de uma leitura — o job e o administrador escrevem na mesma
linha ao mesmo tempo. A resposta à mensagem do usuário entra pelo
`completeReply`, que grava resposta e transcrição juntas e fecha a espera; o
assistente só devolve a troca no `SupportReply`, sem gravar mensagem nem
transcrição.

Os testes não usam rede: o `ApiTestCase` liga `Http::preventStrayRequests()`,
então qualquer chamada HTTP de teste precisa de `Http::fake()` (Receita,
ViaCEP, provedor de IA, webhook) ou o teste falha. A fila dos testes é
síncrona, então o job da resposta roda dentro do `POST /support/chat`.

- `OpenAiAssistantTest` simula o provedor com `Http::fake()` sobre o
  `/chat/completions` — respostas no formato do OpenRouter e no do Gemini (id de
  ferramenta vazio, assinatura do raciocínio), `Http::sequence()` para o loop de
  ferramentas e `Sleep::fake()` para as novas tentativas não esperarem. Confere
  o que foi reenviado ao provedor (`Http::recorded()`) e que a transcrição
  gravada continua válida: toda chamada de ferramenta com a resposta dela.
- `SupportChatTest` roda sem chave (assistente por regras): conversa do
  usuário, passagem para o administrador, permissões, limites (inclusive o
  `throttle:api` por sessão) e concorrência do job (job repetido, respostas
  fora de ordem, conversa ocupada).
- `InputLimitsTest`: números acima do que as colunas guardam (cotação e tabela
  de frete) e filtros que não são texto viram `422`, não `500`; tabela com
  valores absurdos não derruba a cotação.
- `SupportSettingsTest`: motor exibido, **Testar IA**, que a chave nunca sai
  do servidor, segredo do webhook e permissões de admin.

Para o webhook da empresa, o `OutboundUrlGuard` aceita um resolvedor de DNS no
construtor; nos testes de API, `fakeDns()` do `ApiTestCase` registra um
resolvedor falso (e o `WebhookSsrfTest` usa o mesmo recurso para simular DNS
interno e DNS que muda depois de salvar).

---

## Seed de dados iniciais

O seed (`php artisan app:seed`) cria:

| Dado | Quantidade | Credenciais |
|------|-----------|-------------|
| Empresa | 1 (Empresa Modelo Ltda) | — |
| Admin | 1 | `admin@interlinked.io` / `admin123` |
| Usuários | 2 | `marina@interlinked.io`, `rafael@interlinked.io` / `admin123` |
| Transportadoras | 8 | Braspress, Jamef, TNT, Rodonaves, Patrus, Solistica, JSL, Total Express — CNPJs fictícios, mas com dígito verificador válido (a API do cadastro único recusa CNPJ inválido) |
| Tabelas de frete | 8 (uma por transportadora) | 4 rotas × 3 faixas de peso cada |
| Cotações | 3 | NF 000001 (CONTRATADA), 000002 e 000003 (VALIDA) |
| Contrato | 1 | OC gerada para a cotação 000001 |
| Eventos de rastreamento | 3 | Coleta Agendada → Coletado → Em Rota |
| Logs do sistema | 10 | Vários níveis (INFO, WARNING, ERROR) |

> O seed é idempotente via `php artisan app:seed` — **recria** os dados do zero a cada execução.
> Em produção, execute o seed apenas no setup inicial.
