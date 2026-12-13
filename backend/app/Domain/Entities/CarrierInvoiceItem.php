<?php

namespace App\Domain\Entities;

class CarrierInvoiceItem
{
    public function __construct(
        public readonly ?string $id,
        public readonly string $contractId,
        public readonly string $nfNumber,
        public readonly ?string $cteNumber,
        public readonly float $calculatedValue,
        public readonly float $chargedValue,
        public readonly float $approvedValue,
        public readonly ?string $notes = null,
    ) {}

    public function divergence(): float
    {
        return round($this->chargedValue - $this->approvedValue, 2);
    }
}
