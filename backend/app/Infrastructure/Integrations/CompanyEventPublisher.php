<?php

namespace App\Infrastructure\Integrations;

use App\Jobs\DeliverCompanyWebhookJob;
use App\Models\Company;
use App\Models\Contract;
use App\Models\TrackingEvent;

/**
 * Eventos do frete para o webhook da empresa (integração sistêmica). Ligado
 * aos models (AppServiceProvider): cobre contratação pela tela, pela API e
 * pela IA, e evento de rastreio manual ou do sincronismo, sem repetir a
 * chamada em cada caminho.
 */
class CompanyEventPublisher
{
    public function contractCreated(Contract $contract): void
    {
        $this->publish($contract->company_id, 'contrato.criado', $this->contractData($contract));
    }

    public function trackingEventCreated(TrackingEvent $event): void
    {
        $contract = Contract::withoutGlobalScopes()->find($event->contract_id);
        if (! $contract) {
            return;
        }

        $this->publish($contract->company_id, 'rastreio.atualizado', [
            'contrato' => $this->contractData($contract),
            'evento' => [
                'titulo' => $event->title,
                'data' => substr((string) $event->date, 0, 10),
                'hora' => $event->time,
                'observacao' => $event->observation,
                'origem' => $event->origin,
            ],
        ]);
    }

    private function publish(string $companyId, string $event, array $payload): void
    {
        $configured = Company::whereKey($companyId)->whereNotNull('webhook_url')->exists();
        if (! $configured) {
            return;
        }

        // Só depois do commit: contratação desfeita não pode ter sido avisada.
        DeliverCompanyWebhookJob::dispatch($companyId, $event, $payload)->afterCommit();
    }

    private function contractData(Contract $contract): array
    {
        return [
            'id' => $contract->id,
            'documento' => $contract->document_number,
            'nf' => $contract->nf_number,
            'transportadora' => $contract->carrier_name,
            'origem' => $contract->origin_city,
            'destino' => $contract->destination_city.'/'.$contract->destination_state,
            'status' => $contract->status,
            'prazo_dias' => (int) $contract->deadline,
            'valor' => (float) $contract->final_value,
            'cte' => $contract->cte_number,
        ];
    }
}
