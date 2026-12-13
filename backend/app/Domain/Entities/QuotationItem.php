<?php

namespace App\Domain\Entities;

class QuotationItem
{
    public function __construct(
        public readonly ?string $id,
        public readonly string $description,
        public readonly ?string $productCode,
        public readonly ?string $productClass,
        public readonly float $quantity,
        public readonly float $unitValue,
        public readonly float $weight,
        public readonly float $volume,
        public readonly ?float $width,
        public readonly ?float $height,
        public readonly ?float $depth,
        public readonly float $cubageWeight,
        public readonly ?string $notes = null,
    ) {}
}
