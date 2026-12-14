# 04 — Frontend

## Stack

- **Framework:** React 19 (RSC + SSR via TanStack Start)
- **Build:** Vite 7
- **Roteamento:** TanStack Router (file-based routing)
- **Dados:** TanStack Query 5
- **HTTP:** Fetch nativo (`src/lib/api.ts`)
- **CSS:** Tailwind CSS 4
- **UI:** shadcn/ui + Radix UI
- **Ícones:** Lucide React
- **Gráficos:** Recharts
- **Mapa:** react-simple-maps
- **Forms:** react-hook-form + zod
- **Notificações:** sonner

---

## Árvore de diretórios

```
src/
├── routes/                          # File-based routing (TanStack Router)
│   ├── __root.tsx                   # Layout raiz: AuthProvider, SidebarProvider, AppLayout
│   ├── index.tsx                    # / → Painel de Controle (dashboard + relatórios)
│   ├── login.tsx                    # /login → Tela de login
│   ├── cotacoes.index.tsx           # /cotacoes → Lista de cotações
│   ├── cotacoes.nova.tsx            # /cotacoes/nova → Upload XML + formulário manual
│   ├── cotacoes.resultado.tsx       # /cotacoes/resultado → Ranking de transportadoras
│   ├── contratacoes.tsx             # /contratacoes → Lista e gestão de contratos
│   ├── rastreamento.tsx             # /rastreamento → Timeline, POD e importação CSV (Admin)
│   ├── atendimento.tsx              # /atendimento → Chat, conversas (histórico), configuração da IA e webhooks (saída e entrada)
│   ├── transportadoras.tsx          # /transportadoras → Cadastro único (CNPJ primeiro) + tabelas
│   ├── usuarios.tsx                 # /usuarios → Gestão de usuários (Admin only)
│   ├── auditoria.tsx                # /auditoria → Trilha de auditoria (Admin only)
│   └── logs.tsx                     # /logs → Logs do sistema (Admin only)
│
├── components/ui/                   # Primitivos shadcn/ui (Radix-based)
│   └── accordion, alert, avatar, badge, button, card, dialog,
│       dropdown-menu, form, input, label, select, sidebar,
│       skeleton, sonner, table, tabs, textarea, tooltip...
│
├── shared/components/
│   ├── atoms/
│   │   └── StatusBadge.tsx          # Badge colorido de status (cotação, contrato, rastreamento)
│   ├── molecules/
│   │   ├── MetricCard.tsx           # Card de KPI com valor + label + ícone
│   │   └── PageHeader.tsx           # Cabeçalho de página com título + ação
│   └── organisms/
│       ├── AppSidebar.tsx           # Sidebar colapsível com navegação por role
│       ├── AppHeader.tsx            # Header fixo com usuário logado e botão Assistente
│       └── SupportChat.tsx          # Chat com o assistente (gaveta do botão e aba Chat), ChatThread, ChatComposer
│
├── hooks/
│   └── use-auth.tsx                 # AuthProvider + useAuth (login, logout, isAdmin)
│
├── lib/
│   ├── api.ts                       # Cliente HTTP (fetch + cookies httpOnly + CSRF)
│   ├── support-chat.ts              # Tipos do chat (conversa, mensagem), rótulos de status, hora
│   ├── utils.ts                     # cn() helper (clsx + tailwind-merge)
│   ├── config.server.ts             # Configuração do servidor SSR
│   ├── error-capture.ts             # Captura de erros
│   └── error-page.ts                # Componente de página de erro
│
├── router.tsx                       # Instância do TanStack Router
├── server.ts                        # Entrada do servidor SSR (Nitro)
├── start.ts                         # Entry point TanStack Start
└── styles.css                       # Estilos globais + Tailwind CSS 4
```

---

## Rotas TanStack Router

Base URL: `/` (SSR mode)

| Path | Arquivo | Auth | Admin | Descrição |
|------|---------|------|-------|-----------|
| `/login` | `login.tsx` | Público | — | Tela de autenticação; redireciona se logado |
| `/` | `index.tsx` | Requer auth | — | Painel de Controle: KPIs, gráficos, mapa, tabelas |
| `/cotacoes` | `cotacoes.index.tsx` | Requer auth | — | Lista de cotações com filtro por status |
| `/cotacoes/nova` | `cotacoes.nova.tsx` | Requer auth | — | Upload XML da NF-e + formulário manual |
| `/cotacoes/resultado` | `cotacoes.resultado.tsx` | Requer auth | — | Ranking de transportadoras; botão de contratar |
| `/contratacoes` | `contratacoes.tsx` | Requer auth | — | Lista de contratos; PDF, CT-e, cancelar |
| `/rastreamento` | `rastreamento.tsx` | Requer auth | — | Timeline, POD e importação CSV (Admin) |
| `/atendimento` | `atendimento.tsx` | Requer auth | Aba Configuração; assumir e responder conversas | Chat com IA e conversas (ver abaixo) |
| `/transportadoras` | `transportadoras.tsx` | Requer auth | — | Cadastro único de transportadoras + importação de tabela `.json` |
| `/usuarios` | `usuarios.tsx` | Requer auth | Admin | Gestão de usuários da empresa |
| `/auditoria` | `auditoria.tsx` | Requer auth | Admin | Trilha de auditoria |
| `/logs` | `logs.tsx` | Requer auth | Admin | Logs do sistema |

### Guard de autenticação (`__root.tsx`)

```typescript
// AppLayout verifica autenticação a cada render
useEffect(() => {
  if (!loading && !user && pathname !== "/login") {
    navigate({ to: "/login", replace: true });
  }
}, [loading, user, pathname]);
```

### Transportadoras (`transportadoras.tsx`)

Tela do **cadastro único** — a transportadora é a mesma para todas as empresas:

- **Nova transportadora começa pelo CNPJ** (botão **Consultar**, `GET
  /carriers/lookup`). Se a raiz do CNPJ já está no cadastro, a tela avisa e
  oferece **Ver no cadastro**; se o lookup devolve `incomplete` (um cadastro do
  catálogo ainda sem CNPJ, com o nome contido no nome da Receita), mostra "Já
  existe como ..., sem CNPJ" e o botão **Completar**, que abre a edição daquele
  cadastro com o CNPJ e a razão social preenchidos; se não, pré-preenche nome,
  razão social, cidade, UF e contato com os dados da Receita (BrasilAPI). Com a
  BrasilAPI fora, o preenchimento é manual.
- **Trocar o CNPJ depois de consultar limpa o formulário**: os dados vindos da
  Receita eram do CNPJ anterior e não podem ficar.
- No mesmo formulário, a **tabela de frete** pode ser importada de um `.json` no
  formato de `examples/tabela-frete-*.json` (o corpo de `POST /freight-tables`);
  depois de criada, a tabela é ativada. Antes, esse upload não fazia nada.
- Busca por nome, razão social ou CNPJ, e aviso de quantos cadastros estão
  **sem CNPJ** (vieram do catálogo de integráveis).
- Diálogo de **editar/completar**, avisando que o cadastro é compartilhado: o
  CNPJ é editável — completa o cadastro do catálogo ou corrige um preenchido
  (só enquanto nenhuma outra empresa usa a transportadora) e é conferido na
  Receita; inativar; e **excluir** — que o backend recusa (409) se a
  transportadora estiver em uso por qualquer empresa. Os `409`/`422` do backend
  (outra empresa usa, CNPJ de outra empresa na Receita) aparecem como mensagem
  na tela.

### Chat com o assistente (`SupportChat.tsx`)

O botão **Assistente** no `AppHeader` (`ChatLauncher`) abre o chat numa gaveta
lateral (`Sheet`) em qualquer tela; o componente só monta, e só consulta a API,
com a gaveta aberta. O mesmo `SupportChat` é a aba **Chat** da tela
Atendimento.

- Carrega `GET /support/chat` e envia com `POST /support/chat`; a resposta da
  mutation já substitui o cache da conversa.
- Enquanto `awaiting_reply`, mostra "Assistente digitando…" e consulta a cada
  **2,5 s**; no mesmo ritmo também enquanto a última mensagem for do usuário com
  a conversa em `ia` (a resposta está a caminho, mesmo que o "digitando" tenha
  caído numa corrida entre duas respostas). Com a conversa em `humano`, a cada
  **5 s** (para a resposta do administrador aparecer sem recarregar); fora
  disso, não consulta.
- O campo de texto (`ChatComposer`) só é limpo depois que o envio dá certo: com
  `429` ou `422`, o texto fica para o usuário reenviar.
- **Nova conversa** chama `POST /support/chat/new`.
- O texto da IA é renderizado como texto puro: só `*trecho*` vira negrito —
  nenhum HTML vindo do modelo chega ao DOM.
- Erros (inclusive o `429` de "Muitas mensagens seguidas") aparecem num toast.

### Atendimento (`atendimento.tsx`)

| Aba | O que faz |
|---|---|
| Chat | O `SupportChat` acima, como o usuário logado |
| Conversas (admin) / Histórico (usuário comum) | Lista com filtros **Aguardando admin**, **Abertas** e **Encerradas** (atualiza a cada 15 s; conversa selecionada a cada 2,5 s enquanto `awaiting_reply`, senão 5 s). Admin vê todas as da empresa, com **Assumir**, **Devolver à IA**, **Encerrar** e resposta como administrador (responder assume a conversa); usuário comum vê só as próprias, sem ações — o filtro é do backend |
| Configuração | Só Admin (a aba nem aparece para os demais). **Cotações**: validade em dias (1–90). **IA do chat**: modelo, provedor e reserva em uso, ou "por regras" sem chave, e o botão **Testar IA** (`POST /support/settings/ai-test`, mostra o tempo de resposta ou o erro do provedor). **Integração sistêmica (webhook de saída)**: URL, **Salvar webhook**, **Enviar teste** e **Gerar novo segredo** — o segredo inteiro aparece uma vez só, com botão de copiar. **Webhook de entrada (rastreio)**: **Gerar token de entrada**, URL de recebimento, token (exibido uma vez) e exemplo de payload. **Notificações**: e-mails (separados por vírgula) e quais tipos vão por e-mail; o sino mostra todos |

### Usuários (`usuarios.tsx`)

As opções de papel são `Usuário` e `Admin` — as antigas (Operacional,
Financeiro, Consulta) não existiam no backend e davam 422. As permissões são do
backend: só admin cria, exclui e muda papel ou status, e não muda os próprios.

---

## Hook: useAuth

Singleton global via `AuthProvider`. A sessão fica no cookie `httpOnly`; o
`localStorage` não guarda mais o token.

**Estado:**
| Campo | Tipo | Descrição |
|-------|------|-----------|
| `user` | `AuthUser \| null` | Dados do usuário logado |
| `loading` | `boolean` | Hidratação inicial em andamento |
| `isAdmin` | `boolean` | `user?.role === "Admin"` |

**Ações:**
| Ação | Descrição |
|------|-----------|
| `login(email, password)` | POST `/login` → cookie httpOnly definido pelo servidor; guarda o usuário em memória |
| `logout()` | POST `/logout` → servidor expira os cookies; limpa o usuário |

**Hidratação inicial:**
```typescript
// Ao montar, o cookie httpOnly é a sessão; /me confirma se ainda vale.
api.get<AuthUser>("/me")
  .then(setUser)
  .catch(() => setUser(null))
  .finally(() => setLoading(false));
```

---

## Cliente HTTP (`src/lib/api.ts`)

### Configuração

- **Base URL:** `/api/v1` (via Vite proxy → `http://localhost:8000`)
- **Autenticação:** cookie `httpOnly` `auth_token`; `credentials: "include"`
- **CSRF:** header `X-CSRF-Token` lido do cookie `csrf_token` em POST/PUT/PATCH/DELETE
- **Sem token em `localStorage`**

### Interface

```typescript
api.get<T>(path)                    // GET
api.post<T>(path, body?)            // POST (JSON ou FormData)
api.put<T>(path, body?)             // PUT
api.patch<T>(path, body?)           // PATCH
api.delete<T>(path)                 // DELETE
```

### Erros

- Lança `Error(body.message || primeiraMensagemDeValidacao || "Erro {status}")`
  para respostas não-ok. Um `422` de validação vem como
  `{ errors: { campo: [mensagens] } }` sem `message`: a tela mostra a primeira
  mensagem (antes mostrava "Erro 422")
- TanStack Query captura e disponibiliza via `error.message`

---

## Componentes Compartilhados

### StatusBadge
**Props:** `status` (string), `variant?`
**Renderiza:** Badge colorido. Cores mapeadas por status (`VALIDA` → verde, `CANCELADA` → vermelho, `Aguardando Transportadora` → amarelo, `Entregue` → verde, etc.)

### MetricCard
**Props:** `title`, `value`, `label?`, `icon?`
**Renderiza:** Card de KPI do painel de controle.

### PageHeader
**Props:** `title`, `description?`, `action?` (ReactNode)
**Renderiza:** Cabeçalho de seção com título, subtítulo e botão de ação primária.

### AppSidebar

Sidebar colapsível com ícone/texto. Grupos de navegação:

| Grupo | Itens | Visível para |
|-------|-------|-------------|
| Principal | Painel, Cotações, Contratações, Rastreamento, Atendimento | Todos |
| Cadastros | Transportadoras | Todos |
| Administração | Usuários, Auditoria, Logs | Admin only |

Rodapé exibe nome + role do usuário logado e botão de logout.

---

## Fluxo de dados

```mermaid
flowchart TD
    Login[/login] -->|api.post /login| Auth[useAuth]
    Auth -->|cookie httpOnly| Cookie[(auth_token + csrf_token)]
    Route[Qualquer rota autenticada] -->|useQuery| Query[TanStack Query]
    Query -->|api.get/post| API[api.ts fetch]
    API -->|cookie + X-CSRF-Token| Backend[Laravel :8000]
    Backend -->|JSON| Query
    Query -->|data| Route
    Route -->|useMutation| Mutation[TanStack Query]
    Mutation -->|api.post/patch/delete| Backend
```

---

## Diagrama de Navegação

```mermaid
flowchart TD
    Login[/login] -->|autenticado| Painel[/ - Painel]
    Painel -->|clica Cotações| Cotacoes[/cotacoes]
    Cotacoes -->|Nova Cotação| Nova[/cotacoes/nova - Upload XML]
    Nova -->|Cotar| Resultado[/cotacoes/resultado - Ranking]
    Resultado -->|Contratar| Contratos[/contratacoes]
    Contratos -->|PDF| PDF[Download Solicitação Coleta]
    Contratos -->|Rastrear| Rastreamento[/rastreamento]
    Painel -->|clica Atendimento| Atendimento[/atendimento]
    Painel -->|botão Assistente, em qualquer tela| Chat[Gaveta do chat]
    Painel -->|admin| Usuarios[/usuarios]
    Painel -->|admin| Auditoria[/auditoria]
    Painel -->|admin| Logs[/logs]
    Painel -->|cadastros| Transportadoras[/transportadoras]
```
