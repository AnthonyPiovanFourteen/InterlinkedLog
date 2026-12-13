<?php

namespace App\Http\Controllers\Api;

use App\Application\Services\CompanyNotifier;
use App\Application\UseCases\Tracking\GenerateTrackingWebhookTokenUseCase;
use App\Domain\Entities\AppNotification;
use App\Domain\Entities\Contract;
use App\Domain\Entities\Role;
use App\Domain\Entities\TrackingEvent;
use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\TrackingEventRepository;
use App\Domain\Repositories\TrackingWebhookTokenRepository;
use App\Domain\Services\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class TrackingWebhookController extends Controller
{
    public function __construct(
        private TrackingWebhookTokenRepository $tokens,
        private GenerateTrackingWebhookTokenUseCase $generateToken,
        private TenantContext $tenant,
        private ContractRepository $contracts,
        private TrackingEventRepository $tracking,
        private CompanyNotifier $notifier,
    ) {}

    public function generateToken(Request $request): JsonResponse
    {
        if ($request->attributes->get('user_role') !== Role::ADMIN) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        return response()->json([
            'data' => $this->generateToken->execute(
                (string) $request->attributes->get('company_id'),
            ),
        ], 201);
    }

    public function receive(Request $request): JsonResponse
    {
        $plain = (string) $request->header('X-Webhook-Token', '');
        if ($plain === '') {
            return response()->json(['message' => 'Token do webhook ausente'], 401);
        }

        $token = $this->tokens->findByHash(hash('sha256', $plain));
        if (! $token) {
            return response()->json(['message' => 'Token do webhook inválido'], 401);
        }

        $validator = Validator::make($request->all(), [
            'contract_id' => 'nullable|uuid',
            'document_number' => 'nullable|string|max:60',
            'nf_number' => 'nullable|string|max:20',
            'cte_number' => 'nullable|string|max:60',
            'events' => 'required|array|min:1|max:50',
            'events.*.title' => 'required|string|max:255',
            'events.*.date' => 'required|date',
            'events.*.time' => 'required|string|max:10',
            'events.*.observation' => 'nullable|string|max:1000',
            'events.*.external_id' => 'required|string|max:100',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        if (! $request->filled('contract_id')
            && ! $request->filled('document_number')
            && ! $request->filled('nf_number')
            && ! $request->filled('cte_number')) {
            return response()->json(['message' => 'Informe o contrato, documento, NF ou CT-e'], 422);
        }

        $companyId = $token->companyId;
        $contract = $this->contracts->findForCompanyByIdentifiers(
            $companyId,
            $request->only(['contract_id', 'document_number', 'nf_number', 'cte_number']),
        );

        if (! $contract) {
            return response()->json(['message' => 'Contratação não encontrada'], 404);
        }

        $result = $this->tenant->runAs($companyId, function () use ($contract, $request, $companyId) {
            $existing = collect($this->tracking->findByContract($contract->id))
                ->keyBy(fn (TrackingEvent $event) => $event->externalId);

            $accepted = 0;
            $status = $contract->status;
            $statuses = [
                'Coleta Agendada' => Contract::STATUS_SCHEDULED,
                'Coletado' => Contract::STATUS_COLLECTED,
                'Em Trânsito' => Contract::STATUS_IN_TRANSIT,
                'Unidade de Distribuição' => Contract::STATUS_DISTRIBUTION,
                'Saiu para Entrega' => Contract::STATUS_OUT_FOR_DELIVERY,
                'Entregue' => Contract::STATUS_DELIVERED,
            ];
            // Evento atrasado não pode fazer o contrato voltar de etapa. A
            // transportadora pode reenviar o histórico fora de ordem; o status
            // só avança e contrato cancelado é terminal.
            $rank = [
                Contract::STATUS_SCHEDULED => 0,
                Contract::STATUS_COLLECTED => 1,
                Contract::STATUS_IN_TRANSIT => 2,
                Contract::STATUS_DISTRIBUTION => 3,
                Contract::STATUS_OUT_FOR_DELIVERY => 4,
                Contract::STATUS_DELIVERED => 5,
            ];
            $statusRank = $contract->status === Contract::STATUS_CANCELLED
                ? PHP_INT_MAX
                : ($rank[$contract->status] ?? -1);

            foreach ($request->input('events') as $row) {
                $externalId = (string) $row['external_id'];
                $event = TrackingEvent::create(
                    id: Str::orderedUuid()->toString(),
                    contractId: $contract->id,
                    title: (string) $row['title'],
                    date: (string) $row['date'],
                    time: (string) $row['time'],
                    observation: isset($row['observation']) ? (string) $row['observation'] : null,
                    origin: TrackingEvent::ORIGIN_API,
                    externalId: $externalId,
                );
                $this->tracking->save($event);

                if (! $existing->has($externalId)) {
                    $accepted++;

                    $title = mb_strtolower((string) $row['title']);
                    if (str_contains($title, 'entregue')) {
                        $this->notifier->notify(
                            $companyId,
                            AppNotification::TYPE_DELIVERY,
                            'Entrega concluída',
                            "NF {$contract->nfNumber} entregue por {$contract->carrierName}.",
                            $contract->id,
                        );
                    } elseif (str_contains($title, 'ocorrência') || str_contains($title, 'ocorrencia') || str_contains($title, 'atraso')) {
                        $this->notifier->notify(
                            $companyId,
                            AppNotification::TYPE_TRACKING,
                            'Ocorrência no rastreio',
                            "NF {$contract->nfNumber}: {$row['title']}.",
                            $contract->id,
                        );
                    }
                }

                if (isset($statuses[$row['title']])) {
                    $mapped = $statuses[$row['title']];
                    $mappedRank = $rank[$mapped];

                    if ($mappedRank > $statusRank) {
                        $status = $mapped;
                        $statusRank = $mappedRank;
                    }
                }
            }

            if ($status !== $contract->status) {
                $this->contracts->save($contract->withStatus($status, now()->toIso8601String()));
            }

            return ['accepted' => $accepted, 'contract_id' => $contract->id, 'status' => $status];
        });

        if ($token->id !== null) {
            $this->tokens->touch($token->id, now()->toIso8601String());
        }

        return response()->json(['data' => $result]);
    }
}
