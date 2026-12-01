<?php

namespace App\Jobs;

use App\Domain\Repositories\SupportSettingsRepository;
use App\Domain\Services\CompanyWebhook;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;

/**
 * Entrega um evento ao sistema da empresa. Fora da request: o sistema dela
 * lento ou fora do ar não atrasa a contratação nem o rastreio.
 */
class DeliverCompanyWebhookJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public function __construct(
        public string $companyId,
        public string $event,
        public array $payload,
    ) {}

    public function handle(SupportSettingsRepository $settings, CompanyWebhook $webhook): void
    {
        $company = $settings->findByCompany($this->companyId);
        if (! $company || ! $company->webhookConfigured()) {
            return;
        }

        $status = $webhook->send($company, $this->event, $this->payload);

        if ($status >= 200 && $status < 300) {
            return;
        }

        Log::warning('Webhook da empresa recusou o evento', [
            'company' => $this->companyId,
            'event' => $this->event,
            'status' => $status,
            'attempt' => $this->attempts(),
        ]);

        // Devolve para a fila com espera crescente em vez de lançar: com fila
        // síncrona, uma exceção aqui derrubaria a contratação que gerou o evento.
        if ($this->attempts() < $this->tries) {
            $this->release($this->attempts() === 1 ? 10 : 60);
        }
    }
}
