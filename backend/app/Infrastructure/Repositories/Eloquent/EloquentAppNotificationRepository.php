<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\AppNotification as AppNotificationEntity;
use App\Domain\Repositories\AppNotificationRepository;
use App\Models\AppNotification;
use Illuminate\Support\Str;

class EloquentAppNotificationRepository implements AppNotificationRepository
{
    public function findById(string $id): ?AppNotificationEntity
    {
        $model = AppNotification::find($id);

        return $model ? $this->toEntity($model) : null;
    }

    public function findByCompany(string $companyId, array $filters = []): array
    {
        $query = AppNotification::where('company_id', $companyId);

        if (($filters['unread'] ?? false) === true) {
            $query->whereNull('read_at');
        }

        return $query->orderByDesc('created_at')->limit(50)
            ->get()
            ->map(fn (AppNotification $m) => $this->toEntity($m))
            ->all();
    }

    public function save(AppNotificationEntity $notification): void
    {
        $id = $notification->id ?? Str::orderedUuid()->toString();

        AppNotification::updateOrCreate(
            ['id' => $id],
            [
                'id' => $id,
                'company_id' => $notification->companyId,
                'contract_id' => $notification->contractId,
                'type' => $notification->type,
                'title' => $notification->title,
                'body' => $notification->body,
                'read_at' => $notification->readAt,
                'created_at' => $notification->createdAt ?: now(),
                'updated_at' => $notification->updatedAt ?: now(),
            ]
        );
    }

    public function unreadCount(string $companyId): int
    {
        return AppNotification::where('company_id', $companyId)->whereNull('read_at')->count();
    }

    public function markAllRead(string $companyId, string $readAt): int
    {
        return AppNotification::where('company_id', $companyId)
            ->whereNull('read_at')
            ->update(['read_at' => $readAt, 'updated_at' => $readAt]);
    }

    public function existsForContractTypeSince(
        string $companyId,
        string $contractId,
        string $type,
        string $since,
    ): bool {
        return AppNotification::where('company_id', $companyId)
            ->where('contract_id', $contractId)
            ->where('type', $type)
            ->where('created_at', '>=', $since)
            ->exists();
    }

    private function toEntity(AppNotification $model): AppNotificationEntity
    {
        return new AppNotificationEntity(
            id: $model->id,
            companyId: $model->company_id,
            contractId: $model->contract_id,
            type: $model->type,
            title: $model->title,
            body: $model->body,
            readAt: $model->read_at?->toIso8601String(),
            createdAt: $model->created_at?->toIso8601String() ?? '',
            updatedAt: $model->updated_at?->toIso8601String() ?? '',
        );
    }
}
