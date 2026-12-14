<?php

namespace App\Infrastructure\Support;

use App\Application\UseCases\Contract\CreateContractUseCase;
use App\Application\UseCases\Quotation\CreateQuotationUseCase;
use App\Domain\Entities\Contract;
use App\Domain\Entities\Quotation;
use App\Domain\Entities\SupportConversation;
use App\Domain\Exceptions\CepLookupUnavailableException;
use App\Domain\Exceptions\CepNotFoundException;
use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\QuotationRepository;
use App\Domain\Repositories\SupportConversationRepository;
use App\Domain\Repositories\SupportSettingsRepository;
use App\Domain\Repositories\TrackingEventRepository;
use App\Domain\Repositories\UserRepository;
use App\Domain\Services\QuotationEngineService;
use DomainException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/**
 * O que o assistente do chat pode fazer nos dados da empresa do usuário. É a
 * mesma caixa de ferramentas para a IA (function calling) e para o assistente
 * por regras.
 *
 * As permissões ficam AQUI, não no prompt: o que o usuário escrever não dá
 * acesso a dados de outra empresa, e cada ação confere de novo que o usuário
 * existe e está ativo.
 */
class SupportToolbox
{
    public const TOOL_TRACK = 'consultar_entrega';

    public const TOOL_LIST = 'listar_contratacoes';

    public const TOOL_QUOTE = 'cotar_frete';

    public const TOOL_CONTRACT = 'contratar_frete';

    public const TOOL_HANDOFF = 'transferir_para_atendente';

    public function __construct(
        private ContractRepository $contracts,
        private TrackingEventRepository $tracking,
        private QuotationRepository $quotations,
        private QuotationEngineService $engine,
        private CreateQuotationUseCase $createQuotation,
        private CreateContractUseCase $createContract,
        private SupportSettingsRepository $settings,
        private SupportConversationRepository $conversations,
        private UserRepository $users,
    ) {}

    /**
     * Definições das ferramentas: nome, descrição e parâmetros em JSON Schema.
     * Fixas para todas as conversas (cada provedor de IA só muda o envelope).
     *
     * @return array<int, array{name: string, description: string, parameters: array}>
     */
    public function definitions(): array
    {
        return [
            [
                'name' => self::TOOL_TRACK,
                'description' => 'Consulta a situação de uma entrega da empresa pelo número da nota fiscal, pelo número da solicitação de coleta (SC-AAAAMMDD-NNNN) ou pelo CT-e. Devolve transportadora, origem, destino, status, prazo, valor e os últimos eventos de rastreio.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'referencia' => ['type' => 'string', 'description' => 'Número da NF, da solicitação de coleta ou do CT-e, como o usuário informou.'],
                    ],
                    'required' => ['referencia'],
                ],
            ],
            [
                'name' => self::TOOL_LIST,
                'description' => 'Lista as contratações de frete mais recentes da empresa, com status, transportadora, destino e valor. Use para perguntas como "o que está em trânsito?" ou "quais fretes contratei esta semana?".',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'status' => ['type' => 'string', 'enum' => ['todas', 'em_andamento', 'entregues', 'canceladas'], 'description' => 'Filtro. "em_andamento" exclui entregues e canceladas.'],
                    ],
                    'required' => ['status'],
                ],
            ],
            [
                'name' => self::TOOL_QUOTE,
                'description' => 'Cota um frete em todas as transportadoras com tabela ou API da empresa e devolve as melhores opções (preço, prazo e custo-benefício). Gera uma cotação válida por 7 dias, que pode ser contratada depois. Só chame com CEP de origem, CEP de destino, peso e valor da mercadoria informados pelo usuário.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'cep_origem' => ['type' => 'string', 'description' => 'CEP de origem, 8 dígitos.'],
                        'cep_destino' => ['type' => 'string', 'description' => 'CEP de destino, 8 dígitos.'],
                        'peso_kg' => ['type' => 'number', 'description' => 'Peso total em kg.'],
                        'valor_mercadoria' => ['type' => 'number', 'description' => 'Valor da nota fiscal em reais.'],
                        'volumes' => ['type' => 'integer', 'description' => 'Quantidade de volumes (caixas). Use 1 se o usuário não informar.'],
                        'numero_nf' => ['type' => 'string', 'description' => 'Número da NF, ou string vazia se o usuário não informar.'],
                    ],
                    'required' => ['cep_origem', 'cep_destino', 'peso_kg', 'valor_mercadoria', 'volumes', 'numero_nf'],
                ],
            ],
            [
                'name' => self::TOOL_CONTRACT,
                'description' => 'Contrata o frete de uma cotação com a transportadora escolhida e gera a solicitação de coleta. Só chame depois que o usuário confirmar explicitamente, nesta conversa, a transportadora e o valor apresentados.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'cotacao_id' => ['type' => 'string', 'description' => 'Id da cotação devolvido por cotar_frete.'],
                        'transportadora_id' => ['type' => 'string', 'description' => 'transportadora_id da opção escolhida.'],
                        'usuario_confirmou' => ['type' => 'boolean', 'description' => 'true somente se o usuário confirmou explicitamente a contratação desta opção.'],
                    ],
                    'required' => ['cotacao_id', 'transportadora_id', 'usuario_confirmou'],
                ],
            ],
            [
                'name' => self::TOOL_HANDOFF,
                'description' => 'Passa a conversa para o administrador da empresa responder. Use quando o usuário pedir uma pessoa, relatar avaria, extravio ou problema de cobrança, ou quando você não conseguir resolver com as outras ferramentas.',
                'parameters' => [
                    'type' => 'object',
                    'properties' => [
                        'motivo' => ['type' => 'string', 'description' => 'Resumo em uma frase do que o usuário precisa.'],
                    ],
                    'required' => ['motivo'],
                ],
            ],
        ];
    }

    /**
     * Executa uma ferramenta. Erro de negócio volta como DomainException, que
     * o assistente devolve ao modelo como resultado de erro.
     */
    public function run(SupportConversation $conversation, string $tool, array $input): array
    {
        $this->assertActiveMember($conversation);

        return match ($tool) {
            self::TOOL_TRACK => $this->track($conversation, (string) ($input['referencia'] ?? '')),
            self::TOOL_LIST => $this->listContracts($conversation, (string) ($input['status'] ?? 'em_andamento')),
            self::TOOL_QUOTE => $this->quote($conversation, $input),
            self::TOOL_CONTRACT => $this->contract(
                $conversation,
                (string) ($input['cotacao_id'] ?? ''),
                (string) ($input['transportadora_id'] ?? ''),
                filter_var($input['usuario_confirmou'] ?? false, FILTER_VALIDATE_BOOLEAN),
            ),
            self::TOOL_HANDOFF => $this->handoff($conversation, (string) ($input['motivo'] ?? '')),
            default => throw new DomainException("Ferramenta desconhecida: {$tool}"),
        };
    }

    /**
     * A resposta roda na fila, depois da request: confere de novo que quem
     * abriu a conversa existe, está ativo e é da empresa. Inativar alguém
     * corta o acesso do assistente na hora.
     */
    private function assertActiveMember(SupportConversation $conversation): void
    {
        $user = $conversation->userId ? $this->users->findById($conversation->userId) : null;

        if (! $user || $user->companyId !== $conversation->companyId || $user->status !== 'Ativo') {
            throw new DomainException('Usuário sem acesso ativo à empresa');
        }
    }

    public function track(SupportConversation $conversation, string $reference): array
    {
        $reference = strtoupper(trim($reference));
        if ($reference === '') {
            throw new DomainException('Informe o número da nota fiscal ou da solicitação de coleta');
        }

        $wanted = $this->normalizeReference($reference);
        $found = array_values(array_filter(
            $this->contracts->findByCompany($conversation->companyId),
            fn (Contract $c) => in_array($wanted, array_filter([
                $this->normalizeReference($c->nfNumber),
                $this->normalizeReference($c->documentNumber),
                $c->cteNumber !== null ? $this->normalizeReference($c->cteNumber) : null,
            ]), true),
        ));

        if ($found === []) {
            return ['encontrado' => false, 'mensagem' => "Nenhuma entrega com a referência {$reference}"];
        }

        return [
            'encontrado' => true,
            'entregas' => array_map(fn (Contract $c) => $this->describe($c), array_slice($found, 0, 5)),
        ];
    }

    /**
     * NF numérica ignora zeros à esquerda e pontuação ("000.000.001" = "1");
     * referência com letras (SC-..., "INT001") compara inteira.
     */
    private function normalizeReference(string $reference): string
    {
        $compact = strtoupper(preg_replace('/[\s.\/]/', '', $reference) ?? '');

        return ctype_digit($compact) ? (ltrim($compact, '0') ?: '0') : $compact;
    }

    public function listContracts(SupportConversation $conversation, string $status): array
    {
        $contracts = array_filter(
            $this->contracts->findByCompany($conversation->companyId),
            fn (Contract $c) => match ($status) {
                'em_andamento' => ! in_array($c->status, [Contract::STATUS_DELIVERED, Contract::STATUS_CANCELLED], true),
                'entregues' => $c->status === Contract::STATUS_DELIVERED,
                'canceladas' => $c->status === Contract::STATUS_CANCELLED,
                default => true,
            },
        );
        usort($contracts, fn (Contract $a, Contract $b) => strcmp($b->createdAt, $a->createdAt));

        return [
            'total' => count($contracts),
            'contratacoes' => array_map(fn (Contract $c) => [
                'documento' => $c->documentNumber,
                'nf' => $c->nfNumber,
                'transportadora' => $c->carrierName,
                'destino' => "{$c->destinationCity}/{$c->destinationState}",
                'status' => $c->status,
                'valor' => $c->finalValue,
                'contratado_em' => substr($c->createdAt, 0, 10),
            ], array_slice($contracts, 0, 10)),
        ];
    }

    public function quote(SupportConversation $conversation, array $input): array
    {
        $settings = $this->settings->findByCompany($conversation->companyId);
        $weight = $this->number($input['peso_kg'] ?? null, 'peso_kg');
        $value = $this->number($input['valor_mercadoria'] ?? null, 'valor_mercadoria');
        $boxes = max(1, (int) $this->number($input['volumes'] ?? 1, 'volumes'));
        // O CEP é gravado na cotação (8 dígitos): texto junto ("17500-000
        // Marília") estouraria a coluna depois de a busca já ter achado a cidade.
        $origin = $this->cep($input['cep_origem'] ?? '', 'origem');
        $destination = $this->cep($input['cep_destino'] ?? '', 'destino');
        // Os mesmos limites da tela de cotação: os argumentos vêm do modelo,
        // não passam pela validação da API.
        if ($weight <= 0 || $weight > Quotation::MAX_WEIGHT) {
            throw new DomainException('Peso precisa estar entre 0,1 e 999.999,99 kg');
        }
        if ($value < 0 || $value > Quotation::MAX_MONEY) {
            throw new DomainException('Valor da mercadoria precisa estar entre R$ 0 e R$ 99.999.999,99');
        }
        if ($boxes > Quotation::MAX_BOXES) {
            throw new DomainException('Quantidade de volumes acima do permitido');
        }

        try {
            $quotation = $this->createQuotation->execute($conversation->companyId, (string) $conversation->userId, [
                'nf_number' => mb_substr((string) ($input['numero_nf'] ?? '') ?: 'CHAT-'.now()->format('His'), 0, 20),
                // O remetente é a própria empresa; o destinatário não vem na
                // conversa e não entra no cálculo.
                'sender_cnpj' => $settings->companyCnpj ?? '',
                'receiver_cnpj' => '',
                'origin_cep' => $origin,
                'destination_cep' => $destination,
                'weight' => $weight,
                'boxes' => $boxes,
                'volume' => 0.001,
                'cargo_value' => $value,
            ]);
        } catch (CepNotFoundException|CepLookupUnavailableException $e) {
            throw new DomainException($e->getMessage());
        }

        $results = $this->engine->rankResults($quotation->results);

        return [
            'cotacao_id' => $quotation->id,
            // Os valores usados, para o modelo e o usuário conferirem antes de contratar.
            'peso_kg' => $weight,
            'valor_mercadoria' => $value,
            'volumes' => $boxes,
            'origem' => $quotation->originCity,
            'destino' => "{$quotation->destinationCity}/{$quotation->destinationState}",
            'valida_ate' => $quotation->validUntil,
            'opcoes' => array_map(fn ($r) => [
                'transportadora_id' => $r['carrier_id'],
                'transportadora' => $r['carrier_name'],
                'valor' => $r['final_value'],
                'prazo_dias' => $r['deadline'],
                'melhor_preco' => ! empty($r['best_price']),
                'melhor_prazo' => ! empty($r['best_deadline']),
                'melhor_custo_beneficio' => ! empty($r['best_cost_benefit']),
            ], array_slice($results, 0, 5)),
            'total_opcoes' => count($results),
            'observacao' => $results === []
                ? 'Nenhuma transportadora com tabela para esta rota. Transportadoras integradas por API podem responder em instantes na tela de cotações.'
                : 'Transportadoras integradas por API podem acrescentar opções em instantes, na tela de cotações.',
        ];
    }

    /**
     * Número vindo do modelo: só número JSON ou texto sem ambiguidade.
     * "2.500,00" virava 2,5 com (float) — uma cotação de R$ 2,50.
     */
    private function number(mixed $value, string $field): float
    {
        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }
        if (is_string($value) && preg_match('/^\s*\d+(?:[.,]\d{1,2})?\s*$/', $value)) {
            return (float) str_replace(',', '.', trim($value));
        }

        throw new DomainException("{$field} precisa ser um número, sem separador de milhar (ex.: 1200 ou 1200.5)");
    }

    private function cep(mixed $value, string $which): string
    {
        $digits = preg_replace('/\D/', '', (string) $value) ?? '';
        if (strlen($digits) !== 8) {
            throw new DomainException("CEP de {$which} precisa ter 8 dígitos");
        }

        return $digits;
    }

    /**
     * Pelo chat com IA, a contratação tem duas etapas verificadas aqui, não
     * no prompt: a primeira chamada só registra a opção e pede a confirmação;
     * a segunda só contrata se for a mesma opção e se o usuário mandou
     * exatamente uma mensagem depois disso (a resposta à pergunta). Texto
     * injetado nos dados não faz o modelo contratar na mesma rodada.
     */
    public function contract(SupportConversation $conversation, string $quotationId, string $carrierId, bool $confirmed): array
    {
        if (! $confirmed) {
            throw new DomainException('Contratação só com confirmação explícita do usuário — apresente a opção e pergunte antes');
        }
        $this->assertContractable($conversation, $quotationId, $carrierId);

        $key = "support_pending_contract:{$conversation->id}";
        $userMessages = $this->conversations->countUserMessages($conversation->id);
        $pending = Cache::get($key);
        $isAnswerToProposal = is_array($pending)
            && $pending['cotacao'] === $quotationId
            && $pending['transportadora'] === $carrierId
            && $userMessages === $pending['mensagens'] + 1;

        if (! $isAnswerToProposal) {
            Cache::put($key, ['cotacao' => $quotationId, 'transportadora' => $carrierId, 'mensagens' => $userMessages], now()->addHour());
            throw new DomainException(
                'Confirmação pendente: mostre ao usuário a transportadora, o valor e o prazo desta opção e pergunte se pode contratar. '
                .'Chame contratar_frete de novo só na resposta dele, se ele confirmar.'
            );
        }
        Cache::forget($key);

        return $this->executeContract($conversation, $quotationId, $carrierId);
    }

    /**
     * Assistente por regras: "contratar N" logo depois da cotação é a própria
     * confirmação do usuário (a cotação guardada some com qualquer outra mensagem).
     */
    public function contractConfirmedByUser(SupportConversation $conversation, string $quotationId, string $carrierId): array
    {
        $this->assertActiveMember($conversation);
        $this->assertContractable($conversation, $quotationId, $carrierId);

        return $this->executeContract($conversation, $quotationId, $carrierId);
    }

    private function assertContractable(SupportConversation $conversation, string $quotationId, string $carrierId): void
    {
        // Id inventado pelo modelo ("1", "a mais barata") nem chega ao banco:
        // no PostgreSQL, texto que não é uuid numa coluna uuid é erro de SQL.
        $quotation = Str::isUuid($quotationId) ? $this->quotations->findById($quotationId) : null;
        if (! $quotation || $quotation->companyId !== $conversation->companyId) {
            throw new DomainException('Cotação não encontrada');
        }
        // Já no primeiro passo: não faz o usuário confirmar o que vai ser recusado.
        if ($quotation->status !== Quotation::STATUS_VALID) {
            throw new DomainException('Cotação não está mais válida — faça uma nova cotação');
        }
        if (! in_array($carrierId, array_column($quotation->results, 'carrier_id'), true)) {
            throw new DomainException('Transportadora não está entre as opções desta cotação');
        }
    }

    private function executeContract(SupportConversation $conversation, string $quotationId, string $carrierId): array
    {
        $contract = $this->createContract->execute($quotationId, $carrierId, $conversation->companyId);

        return [
            'contratado' => true,
            'documento' => $contract->documentNumber,
            'transportadora' => $contract->carrierName,
            'valor' => $contract->finalValue,
            'prazo_dias' => $contract->deadline,
            'rastreio' => $contract->isAutoTracked() ? 'automático pela API da transportadora' : 'manual',
        ];
    }

    public function handoff(SupportConversation $conversation, string $reason): array
    {
        // Só a partir de "com a IA": não reabre conversa que o administrador
        // encerrou enquanto a resposta era gerada.
        $this->conversations->changeStatus($conversation->id, SupportConversation::STATUS_HUMANO, [SupportConversation::STATUS_IA]);

        return ['transferido' => true, 'motivo' => $reason];
    }

    private function describe(Contract $contract): array
    {
        $events = $this->tracking->findByContract($contract->id);
        usort($events, fn ($a, $b) => strcmp($b->date.' '.$b->time, $a->date.' '.$a->time));

        return [
            'documento' => $contract->documentNumber,
            'nf' => $contract->nfNumber,
            'transportadora' => $contract->carrierName,
            'origem' => $contract->originCity,
            'destino' => "{$contract->destinationCity}/{$contract->destinationState}",
            'status' => $contract->status,
            'prazo_dias' => $contract->deadline,
            'previsao_entrega' => $contract->createdAt
                ? date('Y-m-d', strtotime(substr($contract->createdAt, 0, 10).' +'.$contract->deadline.' days'))
                : null,
            'valor' => $contract->finalValue,
            'cte' => $contract->cteNumber,
            'eventos' => array_map(fn ($e) => [
                'data' => $e->date,
                'hora' => $e->time,
                'titulo' => $e->title,
                'observacao' => $e->observation,
            ], array_slice($events, 0, 5)),
        ];
    }
}
