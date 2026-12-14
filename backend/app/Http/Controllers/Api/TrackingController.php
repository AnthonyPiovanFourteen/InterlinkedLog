<?php

namespace App\Http\Controllers\Api;

use App\Application\Services\CompanyNotifier;
use App\Application\UseCases\Tracking\ImportTrackingCsvUseCase;
use App\Domain\Entities\AppNotification;
use App\Domain\Entities\Contract;
use App\Domain\Entities\Role;
use App\Domain\Entities\TrackingEvent;
use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\TrackingEventRepository;
use DomainException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class TrackingController extends Controller
{
    public function __construct(
        private TrackingEventRepository $trackingRepository,
        private ContractRepository $contractRepository,
        private CompanyNotifier $notifier,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $contracts = $this->contractRepository->findByCompany($companyId, [
            'status' => $request->input('status'),
        ]);

        $data = array_map(function (Contract $c) {
            $events = $this->trackingRepository->findByContract($c->id);

            return [
                'contract_id' => $c->id,
                'nf_number' => $c->nfNumber,
                'carrier_name' => $c->carrierName,
                'origin_city' => $c->originCity,
                'destination_city' => $c->destinationCity,
                'status' => $c->status,
                'deadline' => $c->deadline,
                'has_pod' => $c->podPath !== null,
                'pod_name' => $c->podName,
                'pod_uploaded_at' => $c->podUploadedAt,
                'events' => array_map(fn (TrackingEvent $e) => [
                    'id' => $e->id, 'title' => $e->title,
                    'date' => $e->date, 'time' => $e->time,
                    'observation' => $e->observation,
                ], $events),
            ];
        }, $contracts);

        return response()->json(['data' => $data]);
    }

    public function import(Request $request, ImportTrackingCsvUseCase $importCsv): JsonResponse
    {
        if ($request->attributes->get('user_role') !== Role::ADMIN) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        $validator = Validator::make($request->all(), [
            'file' => 'required|file|mimes:csv,txt|max:2048',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $file = $request->file('file');
        $contents = $file !== null ? file_get_contents($file->getRealPath()) : false;
        if ($contents === false) {
            return response()->json(['message' => 'Não foi possível ler o arquivo.'], 422);
        }

        try {
            $result = $importCsv->execute(
                (string) $request->attributes->get('company_id'),
                $contents,
            );
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['data' => $result]);
    }

    public function show(Request $request, string $contractId): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $contract = $this->contractRepository->findById($contractId);

        if (! $contract || $contract->companyId !== $companyId) {
            return response()->json(['message' => 'Contratação não encontrada'], 404);
        }

        $events = $this->trackingRepository->findByContract($contractId);

        $data = array_map(fn (TrackingEvent $e) => [
            'id' => $e->id, 'title' => $e->title,
            'date' => $e->date, 'time' => $e->time,
            'observation' => $e->observation,
            'created_at' => $e->createdAt,
        ], $events);

        return response()->json(['data' => $data]);
    }

    public function store(Request $request, string $contractId): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $contract = $this->contractRepository->findById($contractId);

        if (! $contract || $contract->companyId !== $companyId) {
            return response()->json(['message' => 'Contratação não encontrada'], 404);
        }

        // Automático e manual não se misturam: em contrato rastreado pela API,
        // o humano só pode acrescentar observação, nunca criar evento. A regra
        // vale no backend, não só na interface.
        if ($contract->isAutoTracked()) {
            return response()->json([
                'message' => 'Rastreio automático: use observações em vez de criar eventos',
            ], 422);
        }

        $validator = Validator::make($request->all(), [
            'title' => 'required|string|max:255',
            'date' => 'required|date',
            'time' => 'required|string',
            'observation' => 'nullable|string',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $event = TrackingEvent::create(
            id: Str::orderedUuid()->toString(),
            contractId: $contractId,
            title: $request->input('title'),
            date: $request->input('date'),
            time: $request->input('time'),
            observation: $request->input('observation', ''),
            origin: TrackingEvent::ORIGIN_MANUAL,
        );

        $this->trackingRepository->save($event);

        $title = mb_strtolower($request->input('title'));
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
                "NF {$contract->nfNumber}: {$request->input('title')}.",
                $contract->id,
            );
        }

        $validStatuses = [
            'Coleta Agendada' => Contract::STATUS_SCHEDULED,
            'Coletado' => Contract::STATUS_COLLECTED,
            'Em Trânsito' => Contract::STATUS_IN_TRANSIT,
            'Unidade de Distribuição' => Contract::STATUS_DISTRIBUTION,
            'Saiu para Entrega' => Contract::STATUS_OUT_FOR_DELIVERY,
            'Entregue' => Contract::STATUS_DELIVERED,
        ];

        if (isset($validStatuses[$request->input('title')])) {
            $updated = $contract->withStatus(
                $validStatuses[$request->input('title')],
                now()->toIso8601String(),
            );
            $this->contractRepository->save($updated);
        }

        return response()->json([
            'data' => ['id' => $event->id, 'title' => $event->title],
        ], 201);
    }

    public function uploadPod(Request $request, string $contractId): JsonResponse
    {
        $companyId = (string) $request->attributes->get('company_id');
        $contract = $this->contractRepository->findById($contractId);

        if (! $contract || $contract->companyId !== $companyId) {
            return response()->json(['message' => 'Contratação não encontrada'], 404);
        }
        if ($contract->status === Contract::STATUS_CANCELLED) {
            return response()->json(['message' => 'Contratação cancelada não aceita comprovante'], 422);
        }

        $validator = Validator::make($request->all(), [
            'file' => 'required|file|mimes:pdf,jpg,jpeg,png|max:10240',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $file = $request->file('file');
        if (! $file) {
            return response()->json(['message' => 'Arquivo não enviado'], 422);
        }

        $extension = strtolower($file->getClientOriginalExtension() ?: 'bin');
        $path = $file->storeAs('pods/'.$companyId, $contractId.'.'.$extension, 'local');
        if ($path === false) {
            return response()->json(['message' => 'Não foi possível salvar o comprovante'], 500);
        }

        if ($contract->podPath && $contract->podPath !== $path) {
            Storage::disk('local')->delete($contract->podPath);
        }

        $now = now()->toIso8601String();
        $updated = $contract->withPod($path, $file->getClientOriginalName(), $now, $now);
        if ($updated->status !== Contract::STATUS_DELIVERED) {
            $updated = $updated->withStatus(Contract::STATUS_DELIVERED, $now);
        }
        $this->contractRepository->save($updated);

        $hasDelivered = collect($this->trackingRepository->findByContract($contractId))
            ->contains(fn (TrackingEvent $e) => mb_strtolower($e->title) === 'entregue');

        if (! $hasDelivered) {
            $event = TrackingEvent::create(
                id: Str::orderedUuid()->toString(),
                contractId: $contractId,
                title: 'Entregue',
                date: now(config('app.local_timezone'))->toDateString(),
                time: now(config('app.local_timezone'))->format('H:i'),
                observation: 'Comprovante de entrega anexado',
                origin: TrackingEvent::ORIGIN_MANUAL,
            );
            $this->trackingRepository->save($event);
        }

        $this->notifier->notify(
            $companyId,
            AppNotification::TYPE_POD,
            'Comprovante de entrega anexado',
            "NF {$contract->nfNumber} marcada como entregue.",
            $contractId,
        );

        return response()->json([
            'data' => [
                'has_pod' => true,
                'pod_name' => $file->getClientOriginalName(),
                'pod_uploaded_at' => $now,
                'status' => Contract::STATUS_DELIVERED,
            ],
        ]);
    }

    public function downloadPod(Request $request, string $contractId)
    {
        $companyId = (string) $request->attributes->get('company_id');
        $contract = $this->contractRepository->findById($contractId);

        if (! $contract || $contract->companyId !== $companyId || ! $contract->podPath) {
            return response()->json(['message' => 'Comprovante não encontrado'], 404);
        }
        if (! Storage::disk('local')->exists($contract->podPath)) {
            return response()->json(['message' => 'Arquivo não encontrado'], 404);
        }

        return Storage::disk('local')->download(
            $contract->podPath,
            $contract->podName ?: basename($contract->podPath),
        );
    }

    /**
     * Observação num evento existente. É o único input manual permitido em
     * contrato com rastreio automático.
     */
    public function annotate(Request $request, string $contractId, string $eventId): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $contract = $this->contractRepository->findById($contractId);

        if (! $contract || $contract->companyId !== $companyId) {
            return response()->json(['message' => 'Contratação não encontrada'], 404);
        }

        $validator = Validator::make($request->all(), ['observation' => 'required|string|max:1000']);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $event = collect($this->trackingRepository->findByContract($contractId))
            ->first(fn (TrackingEvent $e) => $e->id === $eventId);

        if (! $event) {
            return response()->json(['message' => 'Evento não encontrado'], 404);
        }

        $this->trackingRepository->save(new TrackingEvent(
            id: $event->id,
            contractId: $event->contractId,
            title: $event->title,
            date: $event->date,
            time: $event->time,
            observation: $request->input('observation'),
            createdAt: $event->createdAt,
            origin: $event->origin,
            externalId: $event->externalId,
        ));

        return response()->json(['message' => 'Observação registrada']);
    }
}
