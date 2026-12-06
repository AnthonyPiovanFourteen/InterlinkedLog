<?php

namespace App\Domain\Entities;

/**
 * Integração sistêmica da empresa: o webhook para o sistema dela (ERP/CRM)
 * receber os eventos do frete.
 */
class SupportSettings
{
    public function __construct(
        public readonly string $companyId,
        public readonly string $companyName,
        public readonly string $companyCnpj,
        public readonly ?string $webhookUrl = null,
        public readonly ?string $webhookSecret = null,
    ) {}

    public function webhookConfigured(): bool
    {
        return $this->webhookUrl !== null && $this->webhookUrl !== '';
    }
}
