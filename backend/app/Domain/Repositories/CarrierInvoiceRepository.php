<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\CarrierInvoice;

interface CarrierInvoiceRepository
{
    public function findById(string $id): ?CarrierInvoice;

    public function findByCompany(string $companyId, array $filters = []): array;

    public function save(CarrierInvoice $invoice): void;

    public function existsByNumber(
        string $companyId,
        string $carrierId,
        string $invoiceNumber,
        string $series,
        ?string $exceptId = null,
    ): bool;

    /** @return array<string, int|float> */
    public function summary(string $companyId): array;
}
