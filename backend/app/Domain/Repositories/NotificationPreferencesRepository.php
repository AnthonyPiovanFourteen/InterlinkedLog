<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\NotificationPreferences;

interface NotificationPreferencesRepository
{
    public function findByCompany(string $companyId): ?NotificationPreferences;

    public function save(NotificationPreferences $preferences): void;
}
