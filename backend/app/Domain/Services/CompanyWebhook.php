<?php

namespace App\Domain\Services;

use App\Domain\Entities\SupportSettings;

/**
 * Integração sistêmica (empresa média): eventos do frete enviados ao sistema
 * da empresa, assinados com o segredo dela.
 */
interface CompanyWebhook
{
    /** @return int status HTTP da resposta, 0 quando não houve resposta */
    public function send(SupportSettings $settings, string $event, array $payload): int;
}
