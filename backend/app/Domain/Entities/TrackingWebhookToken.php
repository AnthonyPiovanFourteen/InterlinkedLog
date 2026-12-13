<?php

namespace App\Domain\Entities;

class TrackingWebhookToken
{
    public function __construct(
        public readonly ?string $id,
        public readonly string $companyId,
        public readonly string $tokenHash,
        public readonly ?string $lastUsedAt,
        public readonly string $createdAt = '',
        public readonly string $updatedAt = '',
    ) {}
}
