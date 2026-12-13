<?php

namespace App\Application\Services;

use App\Domain\Entities\AppNotification;
use App\Domain\Repositories\AppNotificationRepository;
use Illuminate\Support\Str;

class CompanyNotifier
{
    public function __construct(private AppNotificationRepository $notifications) {}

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

        return $notification;
    }
}
