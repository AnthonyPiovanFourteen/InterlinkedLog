<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\SupportSettings;

interface SupportSettingsRepository
{
    public function findByCompany(string $companyId): ?SupportSettings;

    public function save(SupportSettings $settings): void;
}
