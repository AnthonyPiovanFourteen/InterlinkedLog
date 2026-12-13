<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\FiscalDocument as FiscalDocumentEntity;
use App\Domain\Repositories\FiscalDocumentRepository;
use App\Models\FiscalDocument;
use Illuminate\Support\Str;

class EloquentFiscalDocumentRepository implements FiscalDocumentRepository
{
    public function findById(string $id): ?FiscalDocumentEntity
    {
        $model = FiscalDocument::with('contract')->find($id);

        return $model ? $this->toEntity($model) : null;
    }

    public function findByCompany(string $companyId, array $filters = []): array
    {
        $query = FiscalDocument::with('contract')->where('company_id', $companyId);

        if (! empty($filters['type'])) {
            $query->where('type', $filters['type']);
        }
        if (! empty($filters['contract_id'])) {
            $query->where('contract_id', $filters['contract_id']);
        }
        if (! empty($filters['search'])) {
            $search = trim((string) $filters['search']);
            $query->where(function ($q) use ($search) {
                $q->where('access_key', 'ilike', "%{$search}%")
                    ->orWhere('number', 'ilike', "%{$search}%")
                    ->orWhere('issuer_name', 'ilike', "%{$search}%")
                    ->orWhere('recipient_name', 'ilike', "%{$search}%");
            });
        }
        if (! empty($filters['issued_from'])) {
            $query->whereDate('issued_at', '>=', $filters['issued_from']);
        }
        if (! empty($filters['issued_to'])) {
            $query->whereDate('issued_at', '<=', $filters['issued_to']);
        }

        return $query->orderByDesc('issued_at')->orderByDesc('created_at')
            ->get()
            ->map(fn (FiscalDocument $m) => $this->toEntity($m))
            ->all();
    }

    public function save(FiscalDocumentEntity $document): void
    {
        $id = $document->id ?? Str::orderedUuid()->toString();

        FiscalDocument::updateOrCreate(
            ['id' => $id],
            [
                'id' => $id,
                'company_id' => $document->companyId,
                'contract_id' => $document->contractId,
                'type' => $document->type,
                'access_key' => $document->accessKey,
                'series' => $document->series,
                'number' => $document->number,
                'issued_at' => $document->issuedAt,
                'status' => $document->status,
                'issuer_cnpj' => $document->issuerCnpj,
                'issuer_name' => $document->issuerName,
                'recipient_cnpj' => $document->recipientCnpj,
                'recipient_name' => $document->recipientName,
                'total_value' => $document->totalValue,
                'weight' => $document->weight,
                'volume' => $document->volume,
                'item_count' => $document->itemCount,
                'nfe_keys' => $document->nfeKeys,
                'xml_path' => $document->xmlPath,
                'xml_name' => $document->xmlName,
                'notes' => $document->notes,
                'uploaded_by' => $document->uploadedBy,
                'created_at' => $document->createdAt ?: now(),
                'updated_at' => $document->updatedAt ?: now(),
            ]
        );
    }

    public function existsByKey(
        string $companyId,
        string $type,
        string $accessKey,
        ?string $exceptId = null,
    ): bool {
        return FiscalDocument::where('company_id', $companyId)
            ->where('type', $type)
            ->where('access_key', $accessKey)
            ->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))
            ->exists();
    }

    private function toEntity(FiscalDocument $model): FiscalDocumentEntity
    {
        return new FiscalDocumentEntity(
            id: $model->id,
            companyId: $model->company_id,
            contractId: $model->contract_id,
            type: $model->type,
            accessKey: $model->access_key,
            series: $model->series,
            number: $model->number,
            issuedAt: $model->issued_at?->toIso8601String(),
            status: $model->status,
            issuerCnpj: $model->issuer_cnpj,
            issuerName: $model->issuer_name,
            recipientCnpj: $model->recipient_cnpj,
            recipientName: $model->recipient_name,
            totalValue: $model->total_value !== null ? (float) $model->total_value : null,
            weight: $model->weight !== null ? (float) $model->weight : null,
            volume: $model->volume !== null ? (float) $model->volume : null,
            itemCount: $model->item_count,
            nfeKeys: $model->nfe_keys ?? [],
            xmlPath: $model->xml_path,
            xmlName: $model->xml_name,
            notes: $model->notes,
            uploadedBy: $model->uploaded_by,
            createdAt: $model->created_at?->toIso8601String() ?? '',
            updatedAt: $model->updated_at?->toIso8601String() ?? '',
        );
    }
}
