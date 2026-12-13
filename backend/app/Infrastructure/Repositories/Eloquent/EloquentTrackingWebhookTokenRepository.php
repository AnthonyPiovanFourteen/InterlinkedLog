<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\TrackingWebhookToken as TrackingWebhookTokenEntity;
use App\Domain\Repositories\TrackingWebhookTokenRepository;
use App\Models\TrackingWebhookToken;
use Illuminate\Support\Str;

class EloquentTrackingWebhookTokenRepository implements TrackingWebhookTokenRepository
{
    public function findByHash(string $tokenHash): ?TrackingWebhookTokenEntity
    {
        $model = TrackingWebhookToken::where('token_hash', $tokenHash)->first();

        return $model ? $this->toEntity($model) : null;
    }

    public function findByCompany(string $companyId): ?TrackingWebhookTokenEntity
    {
        $model = TrackingWebhookToken::where('company_id', $companyId)->first();

        return $model ? $this->toEntity($model) : null;
    }

    public function save(TrackingWebhookTokenEntity $token): void
    {
        $id = $token->id ?? Str::orderedUuid()->toString();

        TrackingWebhookToken::updateOrCreate(
            ['id' => $id],
            [
                'id' => $id,
                'company_id' => $token->companyId,
                'token_hash' => $token->tokenHash,
                'last_used_at' => $token->lastUsedAt,
                'created_at' => $token->createdAt ?: now(),
                'updated_at' => $token->updatedAt ?: now(),
            ]
        );
    }

    public function touch(string $id, string $at): void
    {
        TrackingWebhookToken::whereKey($id)->update(['last_used_at' => $at, 'updated_at' => $at]);
    }

    private function toEntity(TrackingWebhookToken $model): TrackingWebhookTokenEntity
    {
        return new TrackingWebhookTokenEntity(
            id: $model->id,
            companyId: $model->company_id,
            tokenHash: $model->token_hash,
            lastUsedAt: $model->last_used_at?->toIso8601String(),
            createdAt: $model->created_at?->toIso8601String() ?? '',
            updatedAt: $model->updated_at?->toIso8601String() ?? '',
        );
    }
}
