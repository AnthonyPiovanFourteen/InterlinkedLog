<?php

namespace App\Domain\Entities;

class CarrierInvoicePayment
{
    public function __construct(
        public readonly ?string $id,
        public readonly string $paidAt,
        public readonly float $amount,
        public readonly string $method,
        public readonly ?string $reference,
        public readonly ?string $notes,
        public readonly ?string $createdBy = null,
        public readonly string $createdAt = '',
    ) {}
}
