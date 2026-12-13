<?php

namespace App\Application\Services;

use App\Domain\Entities\AppNotification;
use App\Domain\Entities\NotificationPreferences;
use App\Domain\Repositories\AppNotificationRepository;
use App\Domain\Repositories\CompanyRepository;
use App\Domain\Repositories\NotificationPreferencesRepository;
use App\Jobs\SendNotificationEmailJob;
use Illuminate\Support\Str;

/**
 * Grava a notificação no sino (se o canal estiver ligado) e enfileira o e-mail
 * (se a empresa tiver endereço e o tipo permitir). Os dois canais são
 * independentes.
 */
class CompanyNotifier
{
    public function __construct(
        private AppNotificationRepository $notifications,
        private CompanyRepository $companies,
        private NotificationPreferencesRepository $preferences,
    ) {}

    public function notify(
        string $companyId,
        string $type,
        string $title,
        ?string $body = null,
        ?string $contractId = null,
    ): ?AppNotification {
        $preferences = $this->preferences->findByCompany($companyId)
            ?? NotificationPreferences::defaults($companyId);

        $notification = null;
        if ($preferences->inAppEnabled($type)) {
            $notification = new AppNotification(
                id: Str::orderedUuid()->toString(),
                companyId: $companyId,
                contractId: $contractId,
                type: $type,
                title: $title,
                body: $body,
                readAt: null,
            );

            $this->notifications->save($notification);
        }

        $company = $this->companies->findById($companyId);
        if ($company?->notificationEmail && $preferences->emailEnabled($type)) {
            SendNotificationEmailJob::dispatch($companyId, $type, $title, $body, $contractId);
        }

        return $notification;
    }
}
