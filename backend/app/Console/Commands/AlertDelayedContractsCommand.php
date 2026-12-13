<?php

namespace App\Console\Commands;

use App\Application\Services\CompanyNotifier;
use App\Domain\Entities\AppNotification;
use App\Domain\Entities\Contract;
use App\Domain\Repositories\AppNotificationRepository;
use App\Models\Contract as ContractModel;
use Illuminate\Console\Command;

class AlertDelayedContractsCommand extends Command
{
    protected $signature = 'tracking:alerts';

    protected $description = 'Cria notificações para contratações fora do prazo';

    public function handle(
        CompanyNotifier $notifier,
        AppNotificationRepository $notifications,
    ): int {
        $contracts = ContractModel::withoutGlobalScopes()
            ->whereNotIn('status', [Contract::STATUS_DELIVERED, Contract::STATUS_CANCELLED])
            ->get();

        $created = 0;

        foreach ($contracts as $contract) {
            $expected = $contract->created_at?->copy()->addDays((int) $contract->deadline);
            if (! $expected || $expected->isFuture()) {
                continue;
            }

            if ($notifications->existsForContractTypeSince(
                $contract->company_id,
                $contract->id,
                AppNotification::TYPE_DELAY,
                now()->subDay()->toIso8601String(),
            )) {
                continue;
            }

            $notifier->notify(
                $contract->company_id,
                AppNotification::TYPE_DELAY,
                'Entrega atrasada',
                "NF {$contract->nf_number} com {$contract->carrier_name} estava prevista para "
                    .$expected->format('d/m/Y').'.',
                $contract->id,
            );
            $created++;
        }

        $this->info("Notificações de atraso criadas: {$created}");

        return self::SUCCESS;
    }
}
