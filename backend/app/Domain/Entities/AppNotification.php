<?php

namespace App\Domain\Entities;

class AppNotification
{
    public const TYPE_TRACKING = 'RASTREIO';

    public const TYPE_DELIVERY = 'ENTREGA';

    public const TYPE_DELAY = 'ATRASO';

    public const TYPE_POD = 'POD';

    public function __construct(
        public readonly ?string $id,
        public readonly string $companyId,
        public readonly ?string $contractId,
        public readonly string $type,
        public readonly string $title,
        public readonly ?string $body,
        public readonly ?string $readAt,
        public readonly string $createdAt = '',
        public readonly string $updatedAt = '',
    ) {}

    public function withReadAt(string $readAt): self
    {
        return new self(
            id: $this->id,
            companyId: $this->companyId,
            contractId: $this->contractId,
            type: $this->type,
            title: $this->title,
            body: $this->body,
            readAt: $readAt,
            createdAt: $this->createdAt,
            updatedAt: $readAt,
        );
    }
}
