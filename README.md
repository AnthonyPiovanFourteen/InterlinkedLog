<p align="center">
  <img src="public/logo.png" alt="InterlinkedLog" height="110">
</p>

<h1 align="center">InterlinkedLog</h1>

<p align="center">
  Cotação, contratação e rastreamento de fretes para pequenas e médias empresas.
</p>

---

Recebe os dados da NF-e e cota em **todas as fontes disponíveis** — as tabelas
de frete que a empresa carregou e as APIs das transportadoras com credencial
configurada — apresentando lado a lado o melhor preço, o melhor prazo e o melhor
custo-benefício, com referência do que já foi pago em rota parecida. Gera o
documento de coleta em PDF e acompanha a carga. Dentro da plataforma, um chat
com IA rastreia, cota e contrata conversando, com os dados da empresa de quem
está logado; empresas com sistema próprio (ERP/CRM) recebem os eventos do frete
por webhook e podem devolver ocorrências de rastreio pelo webhook de entrada.

## Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React 19 + TanStack Start + TanStack Router/Query + Vite + Tailwind + shadcn/ui + recharts + react-simple-maps |
| Backend | Laravel 11 (PHP 8.4) + PostgreSQL 18 + dompdf |
| Autenticação | Cookie `httpOnly` + CSRF (o login também devolve token para clientes de API) |
| Fila | Laravel Queue sobre PostgreSQL (driver `database`), com worker próprio |
| Integrações | Braspress, Jadlog, Jamef, Loggi e Rodonaves; ViaCEP (CEP) e BrasilAPI (CNPJ) |
| Atendimento | Chat com IA dentro da plataforma, por qualquer API no formato da OpenAI — OpenRouter ou Google AI Studio, com plano gratuito, reserva automática entre os dois e assistente por regras sem chave |
| Financeiro | Faturas de frete (contas a pagar): vínculo com contratos, aprovação, pagamento total/parcial e anexos |
| Documentos fiscais | Recebimento de NF-e/CT-e em XML, armazenamento, consulta e vínculo ao contrato — sem emissão |
| Rastreio e alertas | POD/comprovante de entrega, notificações in-app e alerta de atraso |
| Alertas por e-mail | Notificações de entrega, ocorrência, atraso e POD para um e-mail da empresa, com canais por tipo (opcional, via SMTP) |
| Webhook de entrada | Recebimento de eventos de rastreio da transportadora/ERP, com token por empresa e idempotência |
| Agendamento | `php artisan schedule:work` no serviço `scheduler` (sync de rastreio e alertas) |
| Empacotamento | Docker Compose (postgres + backend + worker + scheduler + frontend) |
| Qualidade | PHPUnit, Vitest, PHPStan 5 + PHPat, Pint, ESLint, hadolint, CI com 6 jobs |

## Documentação

| | |
|---|---|
| [`DOC/Changelog.md`](DOC/Changelog.md) | **Histórico de evolução** — o que mudou e por quê |
| [`DOC/ArchitectureAndDesign.md`](DOC/ArchitectureAndDesign.md) | C4, fluxo de cotação, isolamento de tenant |
| [`DOC/APISpecification.md`](DOC/APISpecification.md) | Endpoints e contratos |
| [`DOC/DataRules.md`](DOC/DataRules.md) | Modelo de dados e migrations |
| [`DOC/InfrastructureStack.md`](DOC/InfrastructureStack.md) | Compose, Dockerfiles, variáveis |
| [`DOC/OperationsRunbook.md`](DOC/OperationsRunbook.md) | Backup, fila, primeiro acesso |
| [`DOC/Security.md`](DOC/Security.md) | Autenticação, tenancy, decisões |
| [`DOC/DevelopmentGuide.md`](DOC/DevelopmentGuide.md) | Setup e convenções |
| [`DOC/CodeStack.md`](DOC/CodeStack.md) | Frontend: rotas, componentes, cliente HTTP |

## Pré-requisitos

Só **Docker Desktop** (ou Docker Engine + Compose). Nada mais precisa estar
instalado na máquina.

## Como rodar

```bash
git clone <repo>
cd InterlinkedLog
cp .env.example .env
# demonstração local (admin@interlinked.io / admin123):
printf 'APP_ENV=local\nDEMO_MODE=true\n' >> .env
docker compose up --build -d
```

Na primeira vez leva alguns minutos (baixa imagens, instala dependências,
inicializa o PostgreSQL, roda migrations e, com `DEMO_MODE=true`, o seed de
demonstração). Nas próximas é mais rápido.

Quando os containers estiverem prontos:

- **Frontend:** http://localhost:3000
- **API (via frontend):** http://localhost:3000/api/v1 — o backend não expõe porta pública
- **Login (demo):** `admin@interlinked.io` / `admin123`

Para começar vazio, use apenas `APP_ENV=local` e defina `ADMIN_*` no `.env`
(o entrypoint cria a primeira empresa/admin). Para VPS, siga
[Deploy em VPS](#deploy-em-vps): o quick start acima é de desenvolvimento.

## Comandos úteis

```bash
# Logs ao vivo
docker compose logs -f

# Parar (mantém dados no volume)
docker compose stop

# Iniciar de novo
docker compose start

# Derrubar mantendo o banco
docker compose down

# Derrubar e APAGAR o banco e os anexos (reset total)
docker compose down -v

# Rebuild forçado (se mexer no Dockerfile ou em deps)
docker compose up --build -d
```

## CEPs aceitos pelo motor de cotação

O CEP é resolvido primeiro por um mapa local de prefixos (5 primeiros dígitos,
sem rede) e, fora dele, pelo ViaCEP. CEP inexistente devolve **422**; ViaCEP
fora do ar ou lento, **503**. Para a demo sem depender de rede, use os CEPs do
mapa local:

| Prefixo | Cidade |
|---|---|
| 01000, 02000 | São Paulo / SP |
| 17500 | Marília / SP |
| 20000, 21000 | Rio de Janeiro / RJ |
| 30000, 31000 | Belo Horizonte / MG |
| 40000, 41000 | Salvador / BA |
| 50000, 51000 | Recife / PE |
| 60000, 61000 | Fortaleza / CE |
| 69000 | Manaus / AM |
| 70000, 71000 | Brasília / DF |
| 74000 | Goiânia / GO |
| 80000, 81000 | Curitiba / PR |
| 86020 | Londrina / PR |
| 90000, 91000 | Porto Alegre / RS |

A tabela vive em `backend/app/Infrastructure/Services/QuotationEngine.php`.
Pra suportar mais CEPs em produção, trocar por uma API tipo ViaCEP.

## Integração com transportadoras

Cinco transportadoras têm adaptador de API e vêm cadastradas por padrão. A
integração é **opcional e por transportadora** — dá para integrar a Rodonaves e
deixar as demais cotando por tabela.

| Transportadora | Cotação | Rastreio | Autenticação |
|---|---|---|---|
| Braspress | ✅ | — | Basic Auth |
| Jadlog | ✅ | ✅ | token no cabeçalho |
| Jamef | ✅ | — | Bearer (`accessToken`) |
| Loggi | ✅ | — | OAuth2 client credentials |
| Rodonaves | ✅ | — | OAuth2 password grant |

### Como conectar

Em **Transportadoras**, a coluna *Integração* mostra três estados: `Por tabela`
(sem adaptador), `Conectar` (tem adaptador, falta credencial) e `Integrada`.

O formulário se monta sozinho a partir do que cada adaptador declara —
`requiredSecrets()`, `secretHints()` e `documentationUrl()` na porta
`CarrierGateway`. Transportadora nova nasce com formulário, textos de ajuda e
link da documentação, sem tocar no frontend.

As credenciais são **por empresa**, guardadas criptografadas (`encrypted:array`)
e nunca retornam numa resposta: a API informa apenas **quais** chaves estão
preenchidas.

### O que acontece numa cotação

As tabelas locais respondem na hora, porque são consulta em banco. As APIs vão
para a **fila**, um job por transportadora — assim uma lenta ou fora do ar não
atrasa nem derruba as demais, e cada resultado aparece assim que chega.

`GET /quotations/{id}` devolve `results`, `carriers.pending` e
`carriers.attempts`, com quatro estados por transportadora:

| Estado | Significado |
|---|---|
| `cotada` | devolveu preço |
| `nao_atende` | resposta legítima de negócio — não é erro |
| `indisponivel` | falha da transportadora (timeout, 5xx, limite) |
| `erro` | falha nossa ou de configuração |

### Cotação completa

A tela de nova cotação aceita o fluxo completo de uma PME:

- endereço de coleta e entrega (logradouro, número, complemento, bairro), além
  do CEP;
- data prevista de coleta, modal, tipo de operação e condição CIF/FOB;
- vários itens de carga, cada um com quantidade, valor unitário, peso e
  dimensões (largura, altura, profundidade);
- volume total, peso cubado (`volume × 300 kg/m³`) e peso faturável (o maior
  entre o peso real e o cubado);
- número legível `COT-AAAAMMDD-XXXXXX` por empresa.

A cubagem entra no motor **somente quando a cotação tem itens com dimensões**.
Cotações antigas ou sem itens continuam usando o peso informado. O fator é
configurável por `QUOTATION_CUBAGE_FACTOR` (padrão 300 kg/m³). O XML da NF-e
preenche CEPs, endereços e totais; os itens detalhados podem ser adicionados
manualmente.

**Frete mínimo não é regra do sistema:** o mínimo é negociado entre a empresa e
a transportadora. Taxas legadas chamadas `frete_minimo` ou `cubagem` são
ignoradas no cálculo (a cubagem já entra pelo peso faturável).

A **validade da cotação** é por empresa, em **Atendimento → Configuração →
Cotações** (padrão 7 dias, de 1 a 90). Ao criar uma cotação, o prazo é gravado
em `valid_until`; cotações já criadas mantêm a validade original.

### Conexão com transportadoras por empresa

Cada empresa configura as próprias credenciais em **Transportadoras →
Integrar**. A tela mostra os campos exigidos por gateway, guarda os segredos
criptografados e nunca os devolve na resposta. Com credencial ativa, a cotação
usa a API e o rastreio pode ser automático; sem credencial, a transportadora
continua disponível por tabela e o rastreio fica manual. O modo é definido na
contratação e não muda depois.

### Adicionar uma transportadora nova

1. Criar o adaptador em `app/Infrastructure/Gateways/`, implementando `CarrierGateway`
2. Registrá-lo na tag `carrier.gateways` do `AppServiceProvider`
3. Acrescentar o nome ao `CarrierCatalogSeeder`

A porta não muda. As cinco atuais convivem com autenticações, formatos e número
de chamadas completamente diferentes sem que o contrato tenha sido alterado.

## Rastreamento

O modo é definido **na contratação** e não muda: `automatico` quando a
transportadora tem API com credencial ativa, `manual` caso contrário. Os dois
não se misturam.

Em modo automático, o humano só pode **acrescentar observação** — criar evento é
recusado com 422, e quem alimenta é o sincronismo, agendado a cada 30 minutos
(`php artisan tracking:sync`). A deduplicação usa o identificador do evento na
transportadora, então o job pode rodar quantas vezes for.

**Comprovante de entrega (POD):** a tela de rastreamento aceita PDF/JPG/PNG de
até 10 MB. Ao anexar, a contratação vira `Entregue`, um evento `Entregue` é
criado (se ainda não existir) e o comprovante pode ser baixado depois. O arquivo
fica no volume `backend-storage`.

**Webhook de entrada:** em **Atendimento → Configuração** o admin gera um token
por empresa. A transportadora/ERP envia `POST /api/v1/tracking/webhook` com o
cabeçalho `X-Webhook-Token` e uma lista de eventos; o `external_id` evita
duplicidade (o reenvio não troca o id do evento). O evento atualiza o status,
cria notificação e aparece no rastreamento. O status só avança: evento atrasado
não regride a etapa e contrato cancelado é terminal. O token é guardado como
hash e só aparece uma vez; gerar outro invalida o anterior. O endpoint é
público, limitado a 120 requisições por minuto por IP.

**Importação CSV:** o Admin pode subir o relatório de eventos do portal da
transportadora em `/rastreamento`. Colunas: `contract_id`/`document_number`/
`nf_number`/`cte_number` (uma delas), `title`, `date` (`AAAA-MM-DD` ou
`DD/MM/AAAA`), `time` (`HH:MM`), `observation` e `external_id` (opcional; sem
ele o sistema deriva um hash). Cada linha vira um evento idempotente, o status
só avança e as notificações seguem as regras do evento manual. Até 1.000 linhas.

**Notificações:** o sino no cabeçalho mostra as notificações da empresa
(entrega concluída, ocorrência, comprovante e atraso), com contador de não lidas
e ação de marcar todas. O comando `php artisan tracking:alerts`, agendado a cada
6 horas, cria no máximo uma notificação de atraso por contrato a cada 24 horas;
a data prevista é `created_at + deadline`.

**Alertas por e-mail:** opcional. Em **Atendimento → Configuração →
Notificações**, o admin informa um ou mais e-mails (separados por vírgula) e
escolhe, por tipo, o que também vai por e-mail. O **sino mostra todos os
eventos** e não pode ser desligado; cotações, entregas e atrasos continuam
visíveis na plataforma. Por padrão, o e-mail recebe **entrega, atraso e POD**;
rastreio fica desligado para não virar ruído. Deixar o campo vazio desliga o
canal externo. O envio passa pelo `worker` (job `SendNotificationEmailJob`) e usa
o SMTP configurado nas variáveis `MAIL_*`. Sem SMTP (`MAIL_MAILER=log`, o
padrão), a mensagem fica no log em vez de falhar.

## Faturas de frete (contas a pagar)

O módulo **Faturas** controla a fatura que a transportadora cobra pela
contratação. É uma **conta a pagar**, não faturamento ao cliente e não emissão
fiscal.

- Cadastro manual da fatura (transportadora, número/série, emissão,
  vencimento, forma de pagamento e observações).
- Vínculo com um ou mais contratos; o valor contratado é comparado com o
  cobrado e o aprovado, destacando divergência.
- Fluxo `RECEBIDA → EM_CONFERENCIA → APROVADA → PAGA`, com `CONTESTADA` e
  `CANCELADA`.
- Pagamento total ou parcial, com data, forma, referência e observação.
- **Pagamento exige POD:** cada item da fatura precisa estar vinculado a um
  contrato com comprovante de entrega; sem POD, o pagamento é recusado com
  `422` e a resposta indica a NF pendente.
- Anexo PDF/XML/imagem por fatura, guardado no volume `backend-storage`.
- Resumo de em aberto, vencidas, pagas no mês e divergências.
- Restrito a administradores; cada empresa vê apenas as próprias faturas.

Sem ERP/emissor: o lançamento é manual e o sistema está pronto para receber
integração depois. O backup do PostgreSQL **não** inclui os anexos; copie o
volume `backend-storage` à parte.

## Documentos fiscais (NF-e/CT-e)

O módulo **Documentos** recebe o XML já autorizado/protocolado pela SEFAZ e
guarda o documento para consulta e vínculo com a contratação. **Não emite
NF-e/CT-e**, não assina XML e não substitui o emissor fiscal.

- Upload de XML de **NF-e** ou **CT-e** (até 10 MB), com extração de chave de
  acesso, série, número, emissão, emitente, destinatário, valor, peso, itens e,
  no CT-e, as chaves das NF-e vinculadas.
- XML armazenado no volume `backend-storage` e disponível para download.
- Lista com filtros por tipo, chave/número/emitente e período; detalhe com a
  chave completa.
- Vínculo manual ao contrato; documentos sem vínculo ficam disponíveis para
  associação depois.
- Leitura liberada para a empresa; upload e vínculo restritos a administradores.
- Deduplicação por chave de acesso dentro da empresa.

O XML precisa vir do emissor/transportadora; a ponte sistema-a-sistema com
ERP/SEFAZ continua fora do escopo desta fase.

## Cadastro único de transportadoras

A transportadora é **uma só para todas as empresas** — o cadastro é global. O
que é de cada empresa é a tabela de frete e a credencial de API.

- **Identidade é a raiz do CNPJ** (8 primeiros caracteres): matriz e filiais são
  a mesma transportadora. Cadastro sem CNPJ (o catálogo de integráveis nasce
  assim) é identificado pelo nome normalizado — sem acento, caixa, pontuação e
  sufixo societário (`Carrier::nameKey()`). Homônimos com raízes de CNPJ
  diferentes são empresas diferentes e convivem.
- **CNPJ com dígito verificador**, aceitando o formato alfanumérico da Receita
  (IN RFB 2.229/2024, emitido desde julho de 2026). Gravado sempre com máscara.
  CNPJ inválido herdado do sistema antigo ("N/A", zeros, dígito errado) não é
  identidade: fica guardado em `legacy_cnpj` e o cadastro fica sem CNPJ.
- O banco garante: índice único na raiz (`carriers_cnpj_root_unique`) e no nome
  dos cadastros sem CNPJ (`carriers_name_key_without_cnpj_unique`).
- Cadastrar algo que já existe devolve **409** com o cadastro existente —
  inclusive quando o nome bate com um cadastro do catálogo ainda sem CNPJ (o
  caminho é completá-lo).
- **CNPJ novo é conferido na Receita** (ao completar ou corrigir): o nome do
  cadastro precisa bater com o nome fantasia ou a razão social, senão **422**.
  Com a Receita fora do ar, ou CNPJ ainda não publicado, não há como conferir e
  a alteração passa.
- **O cadastro é compartilhado:** enquanto outra empresa usa a transportadora,
  uma empresa só completa campos em branco — renomear, inativar, corrigir o
  CNPJ ou trocar outro valor preenchido devolve **409** com `data.fields`.
  Reativar é sempre permitido.
- **Transportadora em uso não é excluída** (409 com a contagem de tabelas,
  contratos, cotações e integrações de todas as empresas). Para deixar de usá-la,
  a empresa inativa as próprias tabelas de frete e integrações. As chaves
  estrangeiras para `carriers` são `RESTRICT`: antes eram `CASCADE`, e a exclusão
  levava junto dados de outros clientes.

Na tela **Transportadoras** o cadastro começa pelo CNPJ (**Consultar**): se já
está no cadastro único, a tela avisa e oferece **Ver no cadastro**; se o
catálogo tem a transportadora ainda sem CNPJ, sugere **completar** aquele
cadastro em vez de criar outro; se não, o formulário vem preenchido com os
dados públicos da Receita (BrasilAPI, cache de 30 dias). A tabela de frete pode
ser importada no mesmo formulário, a partir de um `.json` no formato de
`examples/tabela-frete-*.json`.

## Atendimento com IA

O usuário conversa com um assistente **dentro da plataforma**: pelo botão
**Assistente** no topo de qualquer tela (abre o chat numa gaveta lateral) ou
pela tela **Atendimento**. O chat sabe quem está logado e de qual empresa, então
responde com os dados daquela empresa e com as permissões daquele usuário:
consulta entregas, lista contratações, cota e contrata. As permissões são
aplicadas no servidor, na caixa de ferramentas (`SupportToolbox`), não no
prompt — o que o usuário escrever não dá acesso a dados de outra empresa, e a
cada ferramenta o servidor reconfere que o usuário continua ativo e na empresa.

**Motor:** com `LLM_API_KEY`, responde um modelo de linguagem por qualquer API no
formato da OpenAI — OpenRouter (padrão, modelo `openrouter/free`) ou Google AI
Studio (`gemini-flash-latest`), os dois com plano gratuito. Sem a chave, um
assistente por regras com as mesmas ferramentas; a demonstração funciona sem
conta. Com um segundo provedor em `LLM_FALLBACK_*`, ele assume se o principal
falhar (rede, limite, 5xx, chave) antes de o chat cair nas regras. Com a IA o
pedido vai em linguagem livre; as regras entendem formatos como estes:

```
qual a situação da nota 000001?
cotar 17500-000 para 86020-000, 30 kg, R$ 2.500,00
contratar 1
em andamento
atendente
```

A resposta é gerada na fila (o `worker` precisa estar de pé) e o chat mostra
"digitando…" enquanto isso. Cada mensagem é respondida uma vez só, mesmo se o
job rodar de novo, e respostas que terminam fora de ordem não deixam o
"digitando…" preso. Contratar exige confirmação explícita, conferida no
servidor: pela IA, o frete só é contratado na resposta do usuário à pergunta de
confirmação; pelas regras, *contratar 1* só vale como a mensagem logo depois da
cotação. Reclamação, avaria, problema de cobrança ou pedido de atendente passa a
conversa para o **administrador da empresa**, que responde pela aba
**Conversas** (responder é assumir) e pode devolver à IA ou encerrar. O que o
usuário e o administrador
trocam entra no histórico da IA: se a conversa voltar para ela, a IA tem o
contexto. Resposta da IA que termina depois que o administrador assumiu é
descartada, a não ser que tenha criado algo (cotação ou contratação) — aí ela
chega, como registro do que foi feito. Cada usuário tem uma conversa aberta
por vez (**Nova conversa** encerra a atual); usuário comum vê o próprio
histórico, admin vê todas as conversas da empresa. Conversa com a IA parada há
mais de 24h é encerrada, e a próxima mensagem abre outra; conversa esperando o
administrador não expira.

Em **Atendimento → Configuração** (só admin), o botão **Testar IA** faz uma
chamada curta ao provedor, com as mesmas ferramentas do chat, e mostra se a
chave e o modelo estão respondendo. Se o provedor falha no meio de uma
conversa, o usuário não fica sem resposta: responde o assistente por regras ou,
se alguma ferramenta já foi executada, a conversa vai para o administrador. A
chave é uma só para a plataforma, então cada empresa tem um teto de chamadas
ao provedor por hora (`LLM_COMPANY_CALLS_PER_HOUR`, padrão 100); acima dele,
aquela empresa é atendida pelas regras.

**Integração sistêmica (empresas com ERP/CRM):** com uma URL de webhook
configurada, cada contratação e cada evento de rastreio viram um POST assinado
(`contrato.criado`, `rastreio.atualizado`) para o sistema da empresa. A URL
precisa apontar para um endereço público (HTTPS em produção) — endereço interno
é recusado ao salvar e de novo no envio, contra SSRF. Formato e assinatura em
[`DOC/APISpecification.md`](DOC/APISpecification.md); como ligar a IA e o
webhook em [`DOC/OperationsRunbook.md`](DOC/OperationsRunbook.md).

## Login e fluxo principal

1. Loga com as credenciais acima.
2. **Cotações → Nova cotação**: preenche os dados da NF (ou faz upload do XML
   da NF-e) e o sistema retorna as 8 transportadoras ranqueadas por preço,
   prazo e custo-benefício.
3. **Contratar**: escolhe a transportadora e gera o contrato.
4. **Contratações**: lista os contratos, permite gerar/baixar o PDF, atualizar
   CT-e ou cancelar.
5. **Rastreamento**: mostra eventos dos contratos em andamento.
6. **Atendimento**: chat com o assistente; conversas (admin responde as que a
   IA passou; usuário comum vê o próprio histórico); configuração da IA e do
   webhook (só admin). O mesmo chat abre pelo botão **Assistente** no topo.
7. **Auditoria / Logs**: histórico de ações e logs do sistema.

## Estrutura

```
.
├── Dockerfile              # Frontend (bun + vite dev server)
├── docker-compose.yml      # Orquestra postgres + backend + worker + frontend
├── docker-start.sh         # Atalho para docker compose up --build -d
├── docker-stop.sh          # Atalho para docker compose down
├── postgres-init/          # 01-banco-de-testes.sql: cria interlinkedlog_test na 1ª subida
├── scripts/                # backup-postgres.sh, restore-postgres.sh, integration-check.sh,
│                           # carrier-api-check.sh
├── examples/               # NF-e de exemplo e tabelas de frete (.json/.xlsx)
├── src/
│   ├── routes/             # Páginas (TanStack Router file-based), incl. atendimento.tsx
│   ├── lib/api.ts          # Cliente HTTP do frontend
│   └── components/         # Componentes (shadcn/ui + custom)
├── public/
│   └── brazil-topo.json    # Mapa do Brasil usado no dashboard
└── backend/
    ├── Dockerfile          # Backend (php-fpm + nginx + pdo_pgsql; pdo_mysql só p/ importação)
    ├── docker-entrypoint.sh# Espera o PostgreSQL e roda migrate + seed + php-fpm/nginx
    ├── app/
    │   ├── Console/Commands/   # app:seed, app:create-admin, tracking:sync, db:import-mysql
    │   ├── Application/UseCases/ # Login, cotação, contratação, mensagem do chat
    │   ├── Domain/         # Entidades + repositórios + services (DDD)
    │   ├── Infrastructure/
    │   │   ├── Services/QuotationEngine.php  # Motor de cotação
    │   │   ├── Persistence/  # TextMatch, CarrierRegistryConsolidator, MySqlImporter
    │   │   ├── Support/      # Assistente (IA no formato da OpenAI e regras) + SupportToolbox
    │   │   └── Integrations/ # Webhook da empresa (OutboundUrlGuard: SSRF)
    │   ├── Jobs/           # Cotação nas APIs, rastreio, resposta da IA, webhook
    │   └── Http/Controllers/Api/              # Controllers REST
    ├── database/
    │   ├── migrations/     # Schema PostgreSQL
    │   └── seeders/        # Catálogo de integráveis + dados de demonstração
    └── routes/api.php      # Definição de rotas REST
```

## Configuração

O `.env` da raiz é o caminho normal em desenvolvimento (`APP_ENV=local`) e
**obrigatório em produção** (`APP_KEY` própria). Toda a configuração vem de variáveis de ambiente
injetadas pelo `docker-compose.yml` (o backend **não** gera `.env` na imagem).
Os defaults do compose são seguros para produção (`APP_ENV=production`,
`APP_DEBUG=false`); para desenvolvimento, defina `APP_ENV=local` (e
`DEMO_MODE=true` se quiser dados fictícios). Instalações antigas que tinham
`MYSQL_*` no `.env` precisam trocar para as variáveis novas. O
`.env.example` lista todas as variáveis, incluindo as do proxy TLS.

No compose, cache, sessão e fila usam o driver `database` (no PostgreSQL). A
fila é consumida pelo serviço `worker`.

A IA do chat é opcional e também vem do `.env` da raiz (o compose repassa as
variáveis ao backend e ao worker — é o worker que chama a IA). A chave fica só
no servidor e nunca aparece em resposta da API:

| Variável | Para quê |
|---|---|
| `LLM_API_KEY` | Liga a IA. Sem ela, responde o assistente por regras. Chave gratuita em https://openrouter.ai/keys ou https://aistudio.google.com/apikey |
| `LLM_PROVIDER` | `openrouter` (padrão), `gemini` (Google AI Studio) ou `custom` |
| `LLM_MODEL` | Vazio = padrão do provedor (`openrouter/free` ou `gemini-flash-latest`) |
| `LLM_BASE_URL` | Só para `custom`: qualquer API no formato da OpenAI |
| `LLM_FALLBACK_PROVIDER` / `LLM_FALLBACK_API_KEY` | Provedor de reserva: `gemini`, `openrouter` ou `custom` + chave. Sem os dois, não há reserva |
| `LLM_FALLBACK_MODEL` / `LLM_FALLBACK_BASE_URL` | Opcionais; vazio usa o padrão do provedor de reserva |
| `LLM_COMPANY_CALLS_PER_HOUR` | Chamadas ao provedor por empresa por hora (padrão `100`). Acima disso, aquela empresa é atendida pelas regras |

Os **alertas por e-mail** usam o SMTP do `.env` da raiz (o compose repassa as
variáveis ao backend e ao worker). Sem `MAIL_MAILER=smtp`, o e-mail fica no log:

| Variável | Para quê |
|---|---|
| `MAIL_MAILER` | `log` (padrão, não envia) ou `smtp` |
| `MAIL_HOST` / `MAIL_PORT` | Servidor SMTP e porta (`587` padrão; `465` com `MAIL_SCHEME=smtps`) |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | Credenciais do SMTP |
| `MAIL_SCHEME` | `smtp` (padrão) ou `smtps` |
| `MAIL_FROM_ADDRESS` / `MAIL_FROM_NAME` | Remetente das mensagens |

Para rodar **fora do Docker**, use os templates `.env.example` e
`backend/.env.example` como ponto de partida (o backend exige PHP com
`pdo_pgsql`, e o usuário do banco precisa poder criar a extensão `unaccent` —
ou ela já deve existir, em qualquer schema: a migration detecta onde está, como
o `extensions` do Supabase). Em banco gerenciado, `DB_SSLMODE=require` (lido pelo
`config/database.php`, padrão `prefer`; o compose não repassa essa variável).

### Chave da aplicação em produção

O `docker-compose.yml` traz um `APP_KEY` **default público** (apenas para
desenvolvimento). Com `APP_ENV=production`, o boot do backend **aborta** se
esse default estiver em uso — a chave precisa ser definida no ambiente:

```bash
# gere uma chave
php -r "echo 'base64:' . base64_encode(random_bytes(32)) . PHP_EOL;"

# no .env da raiz (gitignored):
# APP_KEY=base64:<chave gerada>
```

Sem isso, a stack em produção não sobe (mensagem clara no log do container).
Em desenvolvimento (`APP_ENV=local`), o default público é aceito.

A chave também cifra as credenciais de transportadora e o segredo do webhook:
**não troque** depois de popular o banco, ou esses dados ficam ilegíveis.
Guarde-a junto do backup.

## Deploy em VPS

Roteiro mínimo para uma VPS Linux com Docker Engine + Compose:

1. Aponte o DNS do domínio para a VPS e libere no firewall apenas 22 (SSH),
   80 e 443. As portas 3000 e 5432 não precisam ficar públicas.
2. Crie o `.env` na raiz (gitignored) a partir do exemplo:
   ```bash
   cp .env.example .env
   ```
   Edite pelo menos (confirme também que `APP_ENV` **não** ficou em `local`):
   ```dotenv
   APP_KEY=base64:<chave gerada>
   APP_URL=https://seu-dominio
   DEMO_MODE=false
   POSTGRES_PASSWORD=<senha forte>
   ADMIN_COMPANY=<sua empresa>
   ADMIN_EMAIL=<seu e-mail>
   ADMIN_PASSWORD=<senha forte>
   FRONTEND_BIND=127.0.0.1
   TRUSTED_PROXY_IPS=172.28.0.1
   ```
   Gere a chave com `php -r "echo 'base64:'.base64_encode(random_bytes(32)).PHP_EOL;"`
   ou `echo "base64:$(openssl rand -base64 32)"`. O `ADMIN_*` só é usado
   quando o banco está vazio (primeiro boot); se for migrar dados do MySQL,
   deixe o banco vazio (sem `DEMO_MODE`/`ADMIN_*`) e siga a seção de migração
   antes de liberar o uso.
3. Suba a stack:
   ```bash
   docker compose up -d --build --wait
   docker compose ps
   ```
4. Coloque um proxy TLS (Caddy ou nginx) na frente de `127.0.0.1:3000`.
   O proxy precisa enviar `X-Forwarded-Proto: https` e
   `X-Forwarded-For: <IP do cliente>`. O frontend só aceita esses headers de
   um IP listado em `TRUSTED_PROXY_IPS`; de um cliente direto, ele os
   substitui pelo IP real da conexão. Se o proxy **anexar** o próprio IP ao
   `X-Forwarded-For` (em vez de substituir), acrescente-o também em
   `TRUSTED_PROXIES` (backend). Exemplos em
   [`DOC/OperationsRunbook.md`](DOC/OperationsRunbook.md#proxy-tls-vps).
5. Confira `https://seu-dominio` e os logs (`docker compose logs -f backend
   worker`). O backend expõe `/up` só na rede interna; o healthcheck do
   compose já o usa.
6. Agende o backup e copie os dumps para fora da VPS (ver abaixo).

O `FRONTEND_BIND=127.0.0.1` impede que a porta 3000 seja acessada sem passar
pelo proxy TLS. Se o proxy for outro container na mesma rede, use o IP dele
em `TRUSTED_PROXY_IPS` e não publique a porta do frontend. Sem proxy TLS, o
token Bearer (guardado no `localStorage`) trafega em claro — não faça isso em
produção.

> **CORS:** por padrão a API só aceita a origem do `APP_URL`; o frontend fala
> com ela pelo mesmo domínio (proxy `/api`). Se houver outro frontend, liste a
> origem em `CORS_ALLOWED_ORIGINS`.

## Persistência e backup

O PostgreSQL persiste no volume `postgres-data` (montado em
`/var/lib/postgresql`). A porta `5432` só é publicada em `127.0.0.1` — o banco
não fica exposto na rede. Os anexos das faturas ficam no volume
`backend-storage` (`/app/storage/app`) e precisam ser copiados separadamente:
o `pg_dump` não os inclui.

Não há backup automático — agende `./scripts/backup-postgres.sh [dias]`
(`pg_dump -Fc`, gera `backups/interlinkedlog-AAAAMMDD-HHMMSS.dump` e apaga os
mais antigos que a retenção, padrão 7 dias). O dump é gravado num `.partial`,
validado com `pg_restore --list` e só então renomeado: dump que falhou no meio
não deixa arquivo. Restaure periodicamente em um banco separado (recriado do
zero pelo script) conferindo as contagens por tabela:

```bash
./scripts/restore-postgres.sh backups/interlinkedlog-xxx.dump interlinkedlog_restore
```

Sem o segundo argumento, o `restore-postgres.sh` restaura **no banco da
aplicação**: valida o arquivo, restaura num banco temporário com `pg_restore
--single-transaction --exit-on-error` e só então para `backend` e `worker`,
troca o banco pelo restaurado e sobe os dois de volta — o boot aplica as
migrations que faltarem, então voltar para um dump anterior a uma migration
funciona. Se a restauração falhar, o banco em uso não é tocado. Backup
não verificado não é backup — o passo a passo está no
[`OperationsRunbook`](DOC/OperationsRunbook.md).

O seed é **idempotente** (o seeder ignora banco populado, e o entrypoint só
semeia com o banco vazio). Para recarregar os dados de demonstração
intencionalmente, use `migrate:fresh --seed` — `db:seed --force` num banco
populado não faz nada.

## Migrando de uma instalação em MySQL

Até 2026-12-01 o banco era MySQL 8. Os dados de uma instalação antiga passam
para o PostgreSQL com `php artisan db:import-mysql`, que lê o MySQL pela conexão
`mysql_legacy` (`LEGACY_DB_HOST`, `LEGACY_DB_PORT`, `LEGACY_DB_DATABASE`,
`LEGACY_DB_USERNAME`, `LEGACY_DB_PASSWORD`).

1. Faça um backup do MySQL antigo e anote o `APP_KEY` dele. O MySQL precisa
   estar com todas as migrations da época aplicadas (até
   `2026_09_28_120000_add_tracking_mode_to_contracts`) — origem mais antiga é
   recusada, porque as migrations de dados anteriores não são reaplicadas no
   PostgreSQL. Se faltar, rode `php artisan migrate` na instalação antiga.
2. Suba a stack nova **vazia** (sem `DEMO_MODE` nem `ADMIN_*`) com o **mesmo
   `APP_KEY`** — as credenciais de transportadora são copiadas criptografadas e
   só abrem com a chave que as gravou.
3. Confira o que será copiado (o MySQL precisa ser alcançável de dentro do
   container `backend`):

   ```bash
   docker compose exec -e LEGACY_DB_HOST=<host-do-mysql> -e LEGACY_DB_PASSWORD=<senha> \
     backend php artisan db:import-mysql --dry-run
   ```

4. Rode de novo sem o `--dry-run`.

O comando copia as 16 tabelas de negócio em ordem de chave estrangeira, numa
transação só; converte boolean (`tinyint` → `bool`); confere a contagem de cada
tabela antes do commit (qualquer divergência desfaz tudo); e unifica as
transportadoras duplicadas no [cadastro único](#cadastro-único-de-transportadoras).
CNPJ inválido no MySQL vai para `legacy_cnpj` e o comando lista quais foram.
Banco de destino com empresas cadastradas é recusado sem `--force`, que apaga o
que houver nas 16 tabelas e nas do atendimento (`support_*`) antes de copiar.
Numa instalação recém-criada (sem nenhuma empresa) não precisa: o catálogo das
cinco transportadoras integráveis, criado no boot, é substituído pelo do MySQL,
e o que faltar o entrypoint recria no próximo boot do backend.

Cache, sessões e fila **não** são copiados: todos os usuários precisam entrar
de novo. Detalhes no [`OperationsRunbook`](DOC/OperationsRunbook.md).

## Checagem de integração (rede/proxy)

> O script faz login, cotação e contratação. Isso exige dados: rode a stack com
> `DEMO_MODE=true`, que é o único caminho que cria usuário e transportadoras com
> tabela de frete. Numa stack vazia ele falha já no login — é o que o job de
> integração do CI faz.


```bash
docker compose up -d
./scripts/integration-check.sh
```

Rode **antes de deploy** e **após mexer em rede, proxy ou `trustProxies`**.
Cobre: E2E (login → cotação → contratação via `:3000`), isolamento do
throttle de login por cliente (duas origens distintas via frontend) e
bloqueio de `X-Forwarded-For` forjado em requisição direta. Exit code ≠ 0
quando algo regredir — em especial, se o IP fixo do frontend
(`172.28.0.10`) deixar de ser confiado pelo `trustProxies`, o teste de
isolamento falha (o throttle volta a ser global). Idempotente: zera os
contadores de throttle no início, preservando os tokens de sessão.

## Testes

```bash
docker compose up -d
docker compose run --rm test            # suíte PHPUnit contra interlinkedlog_test
./test-all.sh                           # smoke test HTTP local (usa o build PHP sqlite próprio)
```

A suíte tem **371 testes** (unitário, feature, arquitetura), todos rodando em
PostgreSQL — o mesmo banco da aplicação. O `interlinkedlog_test` é criado por
`postgres-init/01-banco-de-testes.sql`, que só roda quando o volume
`postgres-data` é inicializado. Se ele faltar, crie à mão:

```bash
docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" interlinkedlog_test'
```

Nenhum teste usa a internet: o `ApiTestCase` liga `Http::preventStrayRequests()`
(chamada HTTP não simulada com `Http::fake()` falha o teste). O provedor de IA
também é simulado assim, nos formatos do OpenRouter e do Gemini
(`OpenAiAssistantTest`); o resto do chat é testado sem chave, com o assistente
por regras (`SupportChatTest`). Os limites de entrada (números acima do que as
colunas guardam, filtros que não são texto) ficam no `InputLimitsTest`.

O serviço `test` (profile `test`, não sobe com `up -d`) usa a imagem com
dependências de desenvolvimento e **monta o código do working tree como
volume** (`./backend:/app`) com um volume anônimo em `/app/vendor` — o
`vendor/` da imagem prevalece (a suíte funciona mesmo sem `vendor/` no
host). Efeito colateral conhecido do Docker: se `backend/vendor` não
existir no host, o primeiro `run` cria o diretório vazio (root) — para
rodar `composer install` no host depois, remova com `rmdir
backend/vendor`.

## Natureza da cotação (decisão registrada)

**A cotação é orientativa, não vinculante.** O valor no PDF de solicitação de
coleta é a reapresentação do preço da tabela da transportadora — é o que o
próprio documento declara (*"VALORES (Conforme Tabela da Transportadora)"*), e
não há campo de assinatura nem aceite. A confirmação do frete acontece com a
transportadora, que emite o CT-e real (campo `cte_number`, preenchido depois via
`PATCH`).

Consequências assumidas:

- **Não há versionamento de tabela de frete.** O `save()` do repositório
  sobrescreve rotas, faixas e taxas. Uma cotação de setembro não pode ser
  reconstruída se a tabela mudar em outubro — o `quotation_results` guarda o
  preço final, não a tabela que o gerou. Se a cotação passar a ser vinculante
  (cliente contestando valor), versionamento vira pré-requisito.
- **`frete_minimo` e `cubagem` continuam somados como taxas em reais.** A
  semântica provável é piso sobre o frete e fator kg/m³, mas **quem define o
  valor do frete é a tabela da transportadora**, não o sistema. O modelo atual
  (`fee_type` / `value` / `is_percentage`) não permite que a tabela declare o
  comportamento de uma linha, então qualquer interpretação no motor seria o
  sistema adivinhando pelo nome do campo — e falharia em silêncio para uma
  transportadora que use outra nomenclatura. **Pré-requisito:** um campo de
  comportamento em `freight_table_fees` (`flat` / `percentage` /
  `freight_floor` / `cubage_factor`), preenchido na importação por quem lê o
  documento da transportadora. Só então o motor aplica sem interpretar.
- **O `document_number` não é documento fiscal.** Antes usava o prefixo `CT-e `,
  o que dava a impressão de ser um Conhecimento de Transporte emitido pela
  plataforma. Passou a ser `SC-AAAAMMDD-NNNN` (Solicitação de Coleta), coerente
  com o título do PDF. O CT-e real continua vindo da transportadora.

## Cotações e CEP

O CEP é resolvido primeiro pelo mapa local (22 prefixos, sem rede) e, fora
dele, pelo ViaCEP com timeout de 5s e cache de 30 dias no banco. CEP não
encontrado → **422** com o CEP na mensagem (nunca um "São Paulo" silencioso);
serviço de CEP indisponível (inclusive timeout ou falha de rede) → **503**
explícito, nunca 500. Status escolhidos: 422 é
entrada inválida do usuário; 503 é indisponibilidade de infraestrutura.

## Decisões e gotchas

- **Tenancy por Global Scope.** `FreightTable`, `Contract`, `Quotation`,
  `User`, `AuditLog`, `SystemLog`, `CarrierCredential`, `SupportConversation` e
  `SupportMessage` são filtrados por `company_id` lido do `TenantContext`, que o
  `TokenAuthMiddleware` preenche em HTTP. No worker não há request: cada job
  carrega o `company_id` no payload e roda com `TenantContext::runAs()`. Por
  isso a fila é assíncrona (`QUEUE_CONNECTION=database` no compose) — job novo
  que toque dados de tenant segue o mesmo padrão.
- **Comparação sem acento é explícita (`unaccent`)** — no MySQL a collation
  `utf8mb4_unicode_ci` ignorava acento e caixa por conta própria; o PostgreSQL
  compara byte a byte. A migration `postgres_text_matching` cria a extensão
  `unaccent`, a função imutável `immutable_unaccent(text)` (a `unaccent()`
  original é `STABLE` e não pode entrar em índice), o índice
  `freight_table_routes_destination_key_index` em
  `(destination_uf, lower(immutable_unaccent(destination_city)))` e o único
  `users_email_lower_unique` em `lower(email)`. Nos repositórios, comparar
  texto é com `TextMatch::equals`/`contains`, não com `LIKE` — senão a busca
  passa a diferenciar acento sem ninguém perceber. Login por e-mail não
  diferencia caixa.
  A camada SQL casa "Marilia" com "Marília", mas o `QuotationEngine` valida a
  rota em PHP (`mb_strtolower`), que não remove acentos: o resultado final da
  cotação continua sem casar acentos — a troca de banco não mudou isso.
  **Pergunta ao mantenedor (decisão de negócio pendente):** normalizar
  acentos na comparação do engine. A resolução de CEP por ViaCEP (Fase D)
  **ampliou a superfície deste problema**: antes, CEP fora do mapa virava
  "São Paulo" (preço errado, mas com resultado); agora, mais CEPs resolvem
  para a cidade canônica acentuada — se a tabela de frete veio de planilha
  sem acento (`routes[].city` é entrada livre, há `.xlsx` em `examples/`),
  a transportadora é silenciosamente pulada e a cotação volta vazia.
  Trocou-se "preço errado silencioso" por "sem resultado silencioso": é
  melhor (não gera contrato errado), mas a normalização deixou de ser
  ergonomia e virou correção de um caminho que a D.1 tornou mais provável.
- **Composer security advisories desabilitadas no build do backend.** O
  `composer audit` acusa advisories em aberto (12 pacotes, incluindo
  `symfony/yaml` e `guzzlehttp/guzzle`) que bloqueariam o `composer install`
  por padrão; o Dockerfile desabilita o bloqueio. Além disso, o Laravel 11
  saiu da janela de correções de segurança em março/2026. Para um projeto
  acadêmico o risco foi aceito; para uma VPS com dados reais, planeje subir
  o framework e as dependências para versões patcheadas antes de expor.
- **Seed roda no boot apenas quando o banco está vazio.** O entrypoint
  verifica se `companies` tem registros antes de semear; em banco populado o
  seed é ignorado (não há duplicação de empresas no restart). A falha de
  constraint UNIQUE no re-seed continua tolerada com `|| true`.
- **Frontend roda build SSR em produção.** O `Dockerfile` raiz faz
  `bun run build`; o `server.mjs` serve `dist/client` e o SSR e encaminha
  `/api/*` para `backend:8000`. Em desenvolvimento, `bun run dev` usa o proxy
  do Vite.
- **CORS restrito ao `APP_URL`.** `config/cors.php` só libera a origem
  pública (ou `CORS_ALLOWED_ORIGINS`); o `ForceJsonResponse` não injeta mais
  `Access-Control-Allow-Origin: *`. O frontend usa o proxy same-origin, então
  não precisa de CORS cruzado.
- **Token de sessão em `localStorage` (decisão adiada).** Qualquer XSS
  exfiltra a sessão. Migrar para cookie `httpOnly` + `SameSite` exige
  mudança coordenada de backend e frontend (emissão do cookie no login,
  esquema CSRF — o cookie `httpOnly` não é legível por JS — e remoção do
  `localStorage` no cliente), com risco de implementar pela metade (dupla
  fonte de verdade ou `SameSite` incorreto). Adiado até existir demanda
  explícita; o risco assumido é o vazamento de sessão via XSS.
- **`TrustProxies` restrito ao frontend.** O backend confia apenas no IP fixo
  do frontend (`172.28.0.10`); o `TRUSTED_PROXIES` permite acrescentar um
  proxy TLS externo quando ele também aparece no `X-Forwarded-For`. O
  `server.mjs` só repassa `X-Forwarded-For/Proto/Host` de um proxy listado em
  `TRUSTED_PROXY_IPS`; para um cliente direto, ele substitui esses headers
  pelo IP real da conexão, então a forja não escapa do throttle. Nunca use
  `*` no `trustProxies`.
- **`Company::$status` (pendência ao mantenedor).** A coluna `status` não existe na tabela
  `companies`; `GET /api/v1/companies/{id}` sempre devolveu `status: null`. Decisão de negócio:
  adicionar a coluna com o status real, ou remover o campo da resposta. Não implementado.
- **UUID é tipo nativo no PostgreSQL.** Comparar uma coluna `uuid` com texto
  malformado é erro (SQLSTATE `22P02`), e o erro aborta a transação corrente.
  Por isso: parâmetros de rota (`id`, `carrierId`, `contractId`, `eventId` e os
  do `apiResource`) só casam com uuid (`Route::patterns` no
  `AppServiceProvider`) — o resto é 404 no roteador; ids no corpo são
  validados com a regra `uuid` (422); e o `bootstrap/app.php` converte o
  `22P02` que escapar em 404. Parâmetro de rota novo precisa entrar no
  `Route::patterns`.
- **Pendências ao mantenedor (6):** `frete_minimo`/`cubagem` como taxas fixas (piso/fator de
  cubagem), normalização de acentos no motor (ver comparação sem acento acima), token em `localStorage`,
  `trustProxies` fixo no IP do frontend (implementado; revisar ao trocar o proxy), `Company::$status`, e tabela de frete vencida ainda usada na cotação
  quando é a única ativa da transportadora para a rota (com mais de uma, vale a vigente hoje e,
  entre elas, a de início mais recente). A fila assíncrona, que estava nesta lista, foi resolvida
  pelo `TenantContext` (ver tenancy acima).
- **Dependências novas no backend (`composer.json`):** o serviço `test` usa o `vendor` da imagem
  (volume anônimo) — toda mudança em `composer.json` exige `docker compose build test` antes de
  `docker compose run --rm test`. No CI, a análise estática instala deps do commit, não de imagem
  cacheada. O `composer.lock` é versionado: atualizar dependências é `composer update` deliberado,
  com o lock no diff (o Dockerfile instala a partir do lock).
- **Rate limit da API combina sessão e IP.** A prioridade de middleware do
  Laravel roda o `ThrottleRequests` antes do `auth.token`, então o
  `throttle:api` ainda não conhece o usuário — na prática limitava por IP, e
  todo mundo atrás do mesmo endereço (escritório, proxy) dividia 60 requisições
  por minuto; o chat, que consulta a resposta a cada poucos segundos, esgotava isso. Agora o
  limitador `api` é 60/min por token de sessão mais 600/min por IP. O limite do
  chat (12 mensagens por minuto por usuário) fica no controller, onde o usuário
  já é conhecido.
- **Chat com IA: falha do provedor não deixa o usuário sem resposta.** Antes de
  qualquer ferramenta, responde o assistente por regras; depois de uma
  ferramenta (cotação criada, frete contratado), a conversa vai para o
  administrador conferir. A transcrição com o modelo é guardada inteira e
  reenviada sem alteração (Gemini e OpenRouter carregam campos próprios na
  mensagem do assistente), mas a cada chamada vão só as últimas 40 entradas,
  em no máximo ~24 mil caracteres.
- **Permissões de usuário.** Só admin cria, exclui e muda papel ou status de
  usuário; usuário comum edita só o próprio nome, e admin não muda o
  próprio papel nem status. Até a revisão de 2026-12-01 qualquer usuário comum
  podia se promover a Admin. Usuário inativado ou excluído perde a sessão na
  hora.
- **`APP_DEBUG=false` e `APP_ENV=production` por padrão** no compose;
  sobrescreva com `APP_DEBUG=true`/`APP_ENV=local` no `.env` da raiz para
  desenvolvimento.

## Próximos passos

**Integrações**

- Rastreio automático para Braspress, Loggi e Rodonaves: as quatro expõem
  endpoints, mas a documentação pública não traz o formato da resposta — só a
  Jadlog está implementada
- Total Express e Patrus: os portais exigem credencial só para ler a
  documentação
- Disjuntor por transportadora no `QuoteCarrierJob`: hoje uma API fora do ar
  consome 5 s de timeout a cada cotação

**Precificação — pendências de negócio**

- `frete_minimo` e `cubagem` são somados como taxas em reais. A semântica
  provável é piso sobre o frete e fator kg/m³, mas **quem define é a tabela da
  transportadora**, e o modelo (`fee_type`/`value`/`is_percentage`) não permite
  declarar o comportamento de uma linha. Pré-requisito: um campo de
  comportamento em `freight_table_fees`
- Normalizar acentos na comparação de cidade do motor

**Segurança e operação**

- Token em `localStorage` (adiado, ver decisões)
- Atualizar o Laravel 11 (fora do suporte de segurança desde março/2026) e as
  dependências com advisories
- `Company::status` sem coluna correspondente
- Versionamento de tabela de frete, caso a cotação passe a ser vinculante
