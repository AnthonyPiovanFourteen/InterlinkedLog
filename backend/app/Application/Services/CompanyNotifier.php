<?php

namespace App\Application\Services;

use App\Domain\Entities\AppNotification;
use App\Domain\Repositories\AppNotificationRepository;
use App\Domain\Repositories\CompanyRepository;
use App\Jobs\SendNotificationEmailJob;
use Illuminate\Support\Str;

class CompanyNotifier
{
    public function __construct(
        private AppNotificationRepository $notifications,
        private CompanyRepository $companies,
    ) {}

    public function notify(
        string $companyId,
        string $type,
        string $title,
        ?string $body = null,
        ?string $contractId = null,
    ): AppNotification {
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

        // Canal externo opcional: se a empresa tem e-mail de alertas, o job
        // envia depois (fila) sem atrasar a requisição que gerou o evento.
        $company = $this->companies->findById($companyId);
        if ($company?->notificationEmail) {
            SendNotificationEmailJob::dispatch($companyId, $type, $title, $body, $contractId);
        }

        return $notification;
    }
}
