<?php

namespace App\Jobs;

use App\Domain\Repositories\CompanyRepository;
use App\Mail\NotificationMail;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Mail;

/**
 * Envia por e-mail a notificação que já foi gravada no sino. O endereço é
 * lido de novo no envio: se o admin limpou o campo antes, o e-mail não sai.
 */
class SendNotificationEmailJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 30;

    public function __construct(
        public string $companyId,
        public string $type,
        public string $title,
        public ?string $body = null,
        public ?string $contractId = null,
    ) {}

    public function handle(CompanyRepository $companies): void
    {
        $email = $companies->findById($this->companyId)?->notificationEmail;

        if (! $email) {
            return;
        }

        $recipients = array_values(array_filter(array_map('trim', explode(',', $email))));
        if ($recipients === []) {
            return;
        }

        Mail::to($recipients)->send(new NotificationMail(
            type: $this->type,
            title: $this->title,
            body: $this->body,
            contractId: $this->contractId,
        ));
    }
}
