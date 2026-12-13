<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\TrackingWebhookToken;

interface TrackingWebhookTokenRepository
{
    public function findByHash(string $tokenHash): ?TrackingWebhookToken;

    public function findByCompany(string $companyId): ?TrackingWebhookToken;

    public function save(TrackingWebhookToken $token): void;

    public function touch(string $id, string $at): void;
}
