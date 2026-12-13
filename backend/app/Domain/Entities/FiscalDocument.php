<?php

namespace App\Domain\Entities;

class FiscalDocument
{
    public const TYPE_NFE = 'NFE';

    public const TYPE_CTE = 'CTE';

    public const STATUS_AUTHORIZED = 'AUTORIZADA';

    public const STATUS_CANCELLED = 'CANCELADA';

    public const STATUS_VOIDED = 'INUTILIZADA';

    public const STATUS_UNKNOWN = 'DESCONHECIDA';

    /**
     * @param  array<int, string>  $nfeKeys
     */
    public function __construct(
        public readonly ?string $id,
        public readonly string $companyId,
        public readonly ?string $contractId,
        public readonly string $type,
        public readonly string $accessKey,
        public readonly ?string $series,
        public readonly ?string $number,
        public readonly ?string $issuedAt,
        public readonly string $status,
        public readonly ?string $issuerCnpj,
        public readonly ?string $issuerName,
        public readonly ?string $recipientCnpj,
        public readonly ?string $recipientName,
        public readonly ?float $totalValue,
        public readonly ?float $weight,
        public readonly ?float $volume,
        public readonly ?int $itemCount,
        public readonly array $nfeKeys,
        public readonly ?string $xmlPath,
        public readonly ?string $xmlName,
        public readonly ?string $notes,
        public readonly ?string $uploadedBy,
        public readonly string $createdAt = '',
        public readonly string $updatedAt = '',
    ) {}

    public function withContract(?string $contractId, string $updatedAt): self
    {
        return new self(
            id: $this->id,
            companyId: $this->companyId,
            contractId: $contractId,
            type: $this->type,
            accessKey: $this->accessKey,
            series: $this->series,
            number: $this->number,
            issuedAt: $this->issuedAt,
            status: $this->status,
            issuerCnpj: $this->issuerCnpj,
            issuerName: $this->issuerName,
            recipientCnpj: $this->recipientCnpj,
            recipientName: $this->recipientName,
            totalValue: $this->totalValue,
            weight: $this->weight,
            volume: $this->volume,
            itemCount: $this->itemCount,
            nfeKeys: $this->nfeKeys,
            xmlPath: $this->xmlPath,
            xmlName: $this->xmlName,
            notes: $this->notes,
            uploadedBy: $this->uploadedBy,
            createdAt: $this->createdAt,
            updatedAt: $updatedAt,
        );
    }
}
