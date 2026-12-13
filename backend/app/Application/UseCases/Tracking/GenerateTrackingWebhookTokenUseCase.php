<?php

namespace App\Application\UseCases\Tracking;

use App\Domain\Entities\TrackingWebhookToken;
use App\Domain\Repositories\TrackingWebhookTokenRepository;
use Illuminate\Support\Str;

class GenerateTrackingWebhookTokenUseCase
{
    public function __construct(private TrackingWebhookTokenRepository $tokens) {}

    /** @return array{token:string,url:string} */
    public function execute(string $companyId): array
    {
        $plain = bin2hex(random_bytes(32));
        $hash = hash('sha256', $plain);
        $current = $this->tokens->findByCompany($companyId);

        $this->tokens->save(new TrackingWebhookToken(
            id: $current?->id ?: Str::orderedUuid()->toString(),
            companyId: $companyId,
            tokenHash: $hash,
            lastUsedAt: null,
        ));

        return [
            'token' => $plain,
            'url' => rtrim((string) config('app.url'), '/').'/api/v1/tracking/webhook',
        ];
    }
}
