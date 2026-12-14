<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\Quotation as QuotationEntity;
use App\Domain\Entities\QuotationItem;
use App\Domain\Repositories\QuotationRepository;
use App\Infrastructure\Persistence\TextMatch;
use App\Models\Quotation;
use App\Models\QuotationItem as QuotationItemModel;
use App\Models\QuotationResult;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class EloquentQuotationRepository implements QuotationRepository
{
    public function findById(string $id): ?QuotationEntity
    {
        $model = Quotation::with(['results', 'items'])->find($id);
        if (! $model) {
            return null;
        }

        return $this->toEntity($model);
    }

    public function findByIdForUpdate(string $id): ?QuotationEntity
    {
        $model = Quotation::with(['results', 'items'])->whereKey($id)->lockForUpdate()->first();
        if (! $model) {
            return null;
        }

        return $this->toEntity($model);
    }

    public function findByCompany(string $companyId, array $filters = []): array
    {
        $query = Quotation::with(['results', 'items'])->where('company_id', $companyId);

        if (! empty($filters['status'])) {
            // Mesma regra do toEntity(): válida com valid_until no passado é
            // expirada, mesmo que a coluna ainda diga VALIDA.
            $today = $this->today();
            if ($filters['status'] === QuotationEntity::STATUS_VALID) {
                $query->where('status', QuotationEntity::STATUS_VALID)->where('valid_until', '>=', $today);
            } elseif ($filters['status'] === QuotationEntity::STATUS_EXPIRED) {
                $query->where(fn ($q) => $q->where('status', QuotationEntity::STATUS_EXPIRED)
                    ->orWhere(fn ($q) => $q->where('status', QuotationEntity::STATUS_VALID)->where('valid_until', '<', $today)));
            } else {
                $query->where('status', $filters['status']);
            }
        }
        if (! empty($filters['search'])) {
            $search = $filters['search'];
            $query->where(function ($q) use ($search) {
                TextMatch::contains($q, 'nf_number', $search);
                TextMatch::contains($q, 'destination_city', $search, 'or');
            });
        }

        return $query->get()
            ->map(fn ($m) => $this->toEntity($m))
            ->all();
    }

    public function appendResult(string $quotationId, array $result): void
    {
        QuotationResult::updateOrCreate(
            ['quotation_id' => $quotationId, 'carrier_id' => $result['carrier_id']],
            [
                'id' => Str::orderedUuid()->toString(),
                'carrier_name' => $result['carrier_name'],
                'source' => $result['source'] ?? 'tabela',
                'gateway' => $result['gateway'] ?? null,
                'service' => $result['service'] ?? null,
                'protocol' => $result['protocol'] ?? null,
                'freight_value' => $result['freight_value'],
                'fees' => $result['fees'],
                'final_value' => $result['final_value'],
                'deadline' => $result['deadline'],
                'fees_breakdown' => $result['fees_breakdown'] ?? null,
            ]
        );
    }

    public function existsByQuoteNumber(
        string $companyId,
        string $quoteNumber,
        ?string $exceptId = null,
    ): bool {
        return Quotation::where('company_id', $companyId)
            ->where('quote_number', $quoteNumber)
            ->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))
            ->exists();
    }

    public function save(QuotationEntity $quotation): void
    {
        $id = $quotation->id ?? Str::orderedUuid()->toString();

        DB::transaction(function () use ($id, $quotation) {
            Quotation::updateOrCreate(
                ['id' => $id],
                [
                    'id' => $id,
                    'company_id' => $quotation->companyId,
                    'user_id' => $quotation->userId,
                    'quote_number' => $quotation->quoteNumber,
                    'nf_number' => $quotation->nfNumber,
                    'sender_cnpj' => $quotation->senderCnpj,
                    'receiver_cnpj' => $quotation->receiverCnpj,
                    'origin_cep' => $quotation->originCep,
                    'destination_cep' => $quotation->destinationCep,
                    'origin_city' => $quotation->originCity,
                    'destination_city' => $quotation->destinationCity,
                    'destination_state' => $quotation->destinationState,
                    'collection_date' => $quotation->collectionDate,
                    'modal' => $quotation->modal,
                    'operation_type' => $quotation->operationType,
                    'freight_condition' => $quotation->freightCondition,
                    'origin_street' => $quotation->originStreet,
                    'origin_number' => $quotation->originNumber,
                    'origin_complement' => $quotation->originComplement,
                    'origin_district' => $quotation->originDistrict,
                    'destination_street' => $quotation->destinationStreet,
                    'destination_number' => $quotation->destinationNumber,
                    'destination_complement' => $quotation->destinationComplement,
                    'destination_district' => $quotation->destinationDistrict,
                    'weight' => $quotation->weight,
                    'boxes' => $quotation->boxes,
                    'volume' => $quotation->volume,
                    'cargo_value' => $quotation->cargoValue,
                    'cubage_factor' => $quotation->cubageFactor,
                    'cubage_weight' => $quotation->cubageWeight,
                    'billable_weight' => $quotation->billableWeight,
                    'status' => $quotation->status,
                    'valid_until' => $quotation->validUntil,
                    'created_at' => $quotation->createdAt ?: now(),
                    'updated_at' => $quotation->updatedAt ?: now(),
                ]
            );

            if (! empty($quotation->results)) {
                QuotationResult::where('quotation_id', $id)->delete();

                foreach ($quotation->results as $result) {
                    QuotationResult::create([
                        'id' => Str::orderedUuid()->toString(),
                        'quotation_id' => $id,
                        'carrier_id' => $result['carrier_id'],
                        'carrier_name' => $result['carrier_name'],
                        'source' => $result['source'] ?? 'tabela',
                        'gateway' => $result['gateway'] ?? null,
                        'service' => $result['service'] ?? null,
                        'protocol' => $result['protocol'] ?? null,
                        'freight_value' => $result['freight_value'],
                        'fees' => $result['fees'],
                        'final_value' => $result['final_value'],
                        'deadline' => $result['deadline'],
                        'fees_breakdown' => $result['fees_breakdown'] ?? null,
                    ]);
                }
            }

            if (! empty($quotation->items)) {
                QuotationItemModel::where('quotation_id', $id)->delete();

                foreach ($quotation->items as $item) {
                    QuotationItemModel::create([
                        'id' => Str::orderedUuid()->toString(),
                        'quotation_id' => $id,
                        'description' => $item->description,
                        'product_code' => $item->productCode,
                        'product_class' => $item->productClass,
                        'quantity' => $item->quantity,
                        'unit_value' => $item->unitValue,
                        'weight' => $item->weight,
                        'volume' => $item->volume,
                        'width' => $item->width,
                        'height' => $item->height,
                        'depth' => $item->depth,
                        'cubage_weight' => $item->cubageWeight,
                        'notes' => $item->notes,
                    ]);
                }
            }
        });
    }

    /** Hoje no fuso da empresa: a validade vence à meia-noite de Brasília, não de UTC. */
    private function today(): string
    {
        return now(config('app.local_timezone'))->toDateString();
    }

    private function toEntity(Quotation $model): QuotationEntity
    {
        $results = $model->results->map(function ($r) {
            return [
                'carrier_id' => $r->carrier_id,
                'carrier_name' => $r->carrier_name,
                'freight_value' => (float) $r->freight_value,
                'fees' => (float) $r->fees,
                'final_value' => (float) $r->final_value,
                'deadline' => (int) $r->deadline,
                'fees_breakdown' => $r->fees_breakdown,
                'source' => $r->source ?? 'tabela',
                'gateway' => $r->gateway,
                'service' => $r->service,
                'protocol' => $r->protocol,
            ];
        })->toArray();

        $items = $model->items->map(fn (QuotationItemModel $item) => new QuotationItem(
            id: $item->id,
            description: $item->description,
            productCode: $item->product_code,
            productClass: $item->product_class,
            quantity: (float) $item->quantity,
            unitValue: (float) $item->unit_value,
            weight: (float) $item->weight,
            volume: (float) $item->volume,
            width: $item->width !== null ? (float) $item->width : null,
            height: $item->height !== null ? (float) $item->height : null,
            depth: $item->depth !== null ? (float) $item->depth : null,
            cubageWeight: (float) $item->cubage_weight,
            notes: $item->notes,
        ))->all();

        return new QuotationEntity(
            id: $model->id,
            companyId: $model->company_id,
            userId: $model->user_id,
            nfNumber: $model->nf_number,
            senderCnpj: $model->sender_cnpj,
            receiverCnpj: $model->receiver_cnpj,
            originCep: $model->origin_cep,
            destinationCep: $model->destination_cep,
            originCity: $model->origin_city,
            destinationCity: $model->destination_city,
            destinationState: $model->destination_state,
            weight: (float) $model->weight,
            boxes: (int) $model->boxes,
            volume: (float) $model->volume,
            cargoValue: (float) $model->cargo_value,
            status: QuotationEntity::statusOn($model->status, (string) $model->valid_until, $this->today()),
            results: $results,
            validUntil: $model->valid_until,
            createdAt: $model->created_at?->toIso8601String() ?? '',
            updatedAt: $model->updated_at?->toIso8601String() ?? '',
            quoteNumber: $model->quote_number,
            collectionDate: $model->collection_date?->toDateString(),
            modal: $model->modal,
            operationType: $model->operation_type,
            freightCondition: $model->freight_condition,
            originStreet: $model->origin_street,
            originNumber: $model->origin_number,
            originComplement: $model->origin_complement,
            originDistrict: $model->origin_district,
            destinationStreet: $model->destination_street,
            destinationNumber: $model->destination_number,
            destinationComplement: $model->destination_complement,
            destinationDistrict: $model->destination_district,
            cubageFactor: (float) $model->cubage_factor,
            cubageWeight: (float) ($model->cubage_weight ?? 0),
            billableWeight: (float) ($model->billable_weight ?? 0),
            items: $items,
        );
    }
}
