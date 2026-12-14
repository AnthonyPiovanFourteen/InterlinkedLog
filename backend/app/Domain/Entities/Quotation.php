<?php

namespace App\Domain\Entities;

class Quotation
{
    public const STATUS_DRAFT = 'RASCUNHO';

    public const STATUS_VALID = 'VALIDA';

    public const STATUS_EXPIRED = 'EXPIRADA';

    public const STATUS_CONTRACTED = 'CONTRATADA';

    public const STATUS_CANCELLED = 'CANCELADA';

    /*
     * Maiores valores que as colunas guardam (decimal(8,2), decimal(10,2),
     * decimal(8,3)). Acima disso o PostgreSQL recusa o INSERT (SQLSTATE 22003)
     * e a cotação virava erro 500.
     */
    public const MAX_WEIGHT = 999999.99;

    public const MAX_VOLUME = 99999.999;

    public const MAX_MONEY = 99999999.99;

    public const MAX_BOXES = 100000;

    /**
     * @param  array<int, QuotationItem>  $items
     */
    public function __construct(
        public readonly ?string $id,
        public readonly string $companyId,
        public readonly string $userId,
        public readonly string $nfNumber,
        public readonly string $senderCnpj,
        public readonly string $receiverCnpj,
        public readonly string $originCep,
        public readonly string $destinationCep,
        public readonly string $originCity,
        public readonly string $destinationCity,
        public readonly string $destinationState,
        public readonly float $weight,
        public readonly int $boxes,
        public readonly float $volume,
        public readonly float $cargoValue,
        public readonly string $status,
        public readonly array $results,
        public readonly string $validUntil,
        public readonly string $createdAt = '',
        public readonly string $updatedAt = '',
        public readonly ?string $quoteNumber = null,
        public readonly ?string $collectionDate = null,
        public readonly ?string $modal = null,
        public readonly ?string $operationType = null,
        public readonly ?string $freightCondition = null,
        public readonly ?string $originStreet = null,
        public readonly ?string $originNumber = null,
        public readonly ?string $originComplement = null,
        public readonly ?string $originDistrict = null,
        public readonly ?string $destinationStreet = null,
        public readonly ?string $destinationNumber = null,
        public readonly ?string $destinationComplement = null,
        public readonly ?string $destinationDistrict = null,
        public readonly float $cubageFactor = 300.0,
        public readonly float $cubageWeight = 0.0,
        public readonly float $billableWeight = 0.0,
        public readonly array $items = [],
    ) {}

    /**
     * @param  array<int, QuotationItem>  $items
     */
    public static function create(
        string $id,
        string $companyId, string $userId,
        string $nfNumber, string $senderCnpj, string $receiverCnpj,
        string $originCep, string $destinationCep,
        string $originCity, string $destinationCity, string $destinationState,
        float $weight, int $boxes, float $volume, float $cargoValue,
        string $validUntil,
        ?string $quoteNumber = null,
        ?string $collectionDate = null,
        ?string $modal = null,
        ?string $operationType = null,
        ?string $freightCondition = null,
        ?string $originStreet = null,
        ?string $originNumber = null,
        ?string $originComplement = null,
        ?string $originDistrict = null,
        ?string $destinationStreet = null,
        ?string $destinationNumber = null,
        ?string $destinationComplement = null,
        ?string $destinationDistrict = null,
        float $cubageFactor = 300.0,
        float $cubageWeight = 0.0,
        float $billableWeight = 0.0,
        array $items = [],
    ): self {
        return new self(
            id: $id, companyId: $companyId, userId: $userId,
            nfNumber: $nfNumber, senderCnpj: $senderCnpj, receiverCnpj: $receiverCnpj,
            originCep: $originCep, destinationCep: $destinationCep,
            originCity: $originCity, destinationCity: $destinationCity,
            destinationState: $destinationState,
            weight: $weight, boxes: $boxes, volume: $volume, cargoValue: $cargoValue,
            status: self::STATUS_VALID,
            results: [],
            validUntil: $validUntil,
            quoteNumber: $quoteNumber,
            collectionDate: $collectionDate,
            modal: $modal,
            operationType: $operationType,
            freightCondition: $freightCondition,
            originStreet: $originStreet,
            originNumber: $originNumber,
            originComplement: $originComplement,
            originDistrict: $originDistrict,
            destinationStreet: $destinationStreet,
            destinationNumber: $destinationNumber,
            destinationComplement: $destinationComplement,
            destinationDistrict: $destinationDistrict,
            cubageFactor: $cubageFactor,
            cubageWeight: $cubageWeight,
            billableWeight: $billableWeight,
            items: $items,
        );
    }

    /**
     * Status de fato: a cotação vale até o fim do dia de valid_until e depois
     * expira sozinha, sem depender de um job ter rodado. $today em Y-m-d.
     */
    public static function statusOn(string $status, string $validUntil, string $today): string
    {
        return $status === self::STATUS_VALID && substr($validUntil, 0, 10) < $today
            ? self::STATUS_EXPIRED
            : $status;
    }

    /** Peso que o motor usa: cubado quando informado, senão o peso real. */
    public function billableWeightValue(): float
    {
        return $this->billableWeight > 0 ? $this->billableWeight : $this->weight;
    }

    public function withStatus(string $status, string $updatedAt): self
    {
        return new self(
            id: $this->id,
            companyId: $this->companyId,
            userId: $this->userId,
            nfNumber: $this->nfNumber,
            senderCnpj: $this->senderCnpj,
            receiverCnpj: $this->receiverCnpj,
            originCep: $this->originCep,
            destinationCep: $this->destinationCep,
            originCity: $this->originCity,
            destinationCity: $this->destinationCity,
            destinationState: $this->destinationState,
            weight: $this->weight,
            boxes: $this->boxes,
            volume: $this->volume,
            cargoValue: $this->cargoValue,
            status: $status,
            results: $this->results,
            validUntil: $this->validUntil,
            createdAt: $this->createdAt,
            updatedAt: $updatedAt,
            quoteNumber: $this->quoteNumber,
            collectionDate: $this->collectionDate,
            modal: $this->modal,
            operationType: $this->operationType,
            freightCondition: $this->freightCondition,
            originStreet: $this->originStreet,
            originNumber: $this->originNumber,
            originComplement: $this->originComplement,
            originDistrict: $this->originDistrict,
            destinationStreet: $this->destinationStreet,
            destinationNumber: $this->destinationNumber,
            destinationComplement: $this->destinationComplement,
            destinationDistrict: $this->destinationDistrict,
            cubageFactor: $this->cubageFactor,
            cubageWeight: $this->cubageWeight,
            billableWeight: $this->billableWeight,
            items: $this->items,
        );
    }

    /** @param array<int, array<string, mixed>> $results */
    public function withResults(array $results, string $updatedAt): self
    {
        return new self(
            id: $this->id,
            companyId: $this->companyId,
            userId: $this->userId,
            nfNumber: $this->nfNumber,
            senderCnpj: $this->senderCnpj,
            receiverCnpj: $this->receiverCnpj,
            originCep: $this->originCep,
            destinationCep: $this->destinationCep,
            originCity: $this->originCity,
            destinationCity: $this->destinationCity,
            destinationState: $this->destinationState,
            weight: $this->weight,
            boxes: $this->boxes,
            volume: $this->volume,
            cargoValue: $this->cargoValue,
            status: $this->status,
            results: $results,
            validUntil: $this->validUntil,
            createdAt: $this->createdAt,
            updatedAt: $updatedAt,
            quoteNumber: $this->quoteNumber,
            collectionDate: $this->collectionDate,
            modal: $this->modal,
            operationType: $this->operationType,
            freightCondition: $this->freightCondition,
            originStreet: $this->originStreet,
            originNumber: $this->originNumber,
            originComplement: $this->originComplement,
            originDistrict: $this->originDistrict,
            destinationStreet: $this->destinationStreet,
            destinationNumber: $this->destinationNumber,
            destinationComplement: $this->destinationComplement,
            destinationDistrict: $this->destinationDistrict,
            cubageFactor: $this->cubageFactor,
            cubageWeight: $this->cubageWeight,
            billableWeight: $this->billableWeight,
            items: $this->items,
        );
    }
}
