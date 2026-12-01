<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\SupportSettings;
use App\Domain\Repositories\SupportSettingsRepository;
use App\Models\Company;

class EloquentSupportSettingsRepository implements SupportSettingsRepository
{
    public function findByCompany(string $companyId): ?SupportSettings
    {
        $company = Company::find($companyId);

        return $company ? new SupportSettings(
            companyId: $company->id,
            companyName: $company->name,
            companyCnpj: (string) $company->cnpj,
            webhookUrl: $company->webhook_url,
            webhookSecret: $company->webhook_secret,
        ) : null;
    }

    public function save(SupportSettings $settings): void
    {
        Company::whereKey($settings->companyId)->firstOrFail()->update([
            'webhook_url' => $settings->webhookUrl ?: null,
            'webhook_secret' => $settings->webhookSecret ?: null,
        ]);
    }
}
