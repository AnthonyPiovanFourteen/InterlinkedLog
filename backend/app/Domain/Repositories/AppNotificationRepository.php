<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\AppNotification;

interface AppNotificationRepository
{
    public function findById(string $id): ?AppNotification;

    public function findByCompany(string $companyId, array $filters = []): array;

    public function save(AppNotification $notification): void;

    public function unreadCount(string $companyId): int;

    public function markAllRead(string $companyId, string $readAt): int;

    public function existsForContractTypeSince(
        string $companyId,
        string $contractId,
        string $type,
        string $since,
    ): bool;
}
