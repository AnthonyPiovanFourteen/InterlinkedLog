<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\NotificationPreferences;
use App\Domain\Repositories\NotificationPreferencesRepository;
use App\Models\NotificationPreference;

class EloquentNotificationPreferencesRepository implements NotificationPreferencesRepository
{
    public function findByCompany(string $companyId): ?NotificationPreferences
    {
        $model = NotificationPreference::find($companyId);

        if (! $model) {
            return null;
        }

        $inApp = [];
        $email = [];
        foreach (NotificationPreferences::TYPES as $type => $column) {
            $inApp[$type] = (bool) $model->getAttribute($column.'_in_app');
            $email[$type] = (bool) $model->getAttribute($column.'_email');
        }

        return new NotificationPreferences($companyId, $inApp, $email);
    }

    public function save(NotificationPreferences $preferences): void
    {
        $values = ['company_id' => $preferences->companyId];
        foreach ($preferences->toArray() as $type => $channels) {
            $column = NotificationPreferences::TYPES[$type];
            $values[$column.'_in_app'] = $channels['in_app'];
            $values[$column.'_email'] = $channels['email'];
        }

        NotificationPreference::updateOrCreate(
            ['company_id' => $preferences->companyId],
            $values,
        );
    }
}
