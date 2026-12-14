<?php

namespace App\Infrastructure\Services;

use App\Domain\Entities\CarrierStatus;
use App\Domain\Entities\Quotation;
use App\Domain\Exceptions\CepNotFoundException;
use App\Domain\Repositories\CarrierRepository;
use App\Domain\Repositories\FreightTableRepository;
use App\Domain\Services\CepLookupService;
use App\Domain\Services\QuotationEngineService;
use App\Infrastructure\Persistence\TextMatch;

class QuotationEngine implements QuotationEngineService
{
    public function __construct(
        private CarrierRepository $carrierRepository,
        private FreightTableRepository $freightTableRepository,
        private CepLookupService $cepLookupService,
    ) {}

    public function cepToCity(string $cep): array
    {
        $city = $this->cepLookupService->lookup($cep);
        if (! $city) {
            throw new CepNotFoundException($cep);
        }

        return $city;
    }

    public function process(Quotation $quotation): array
    {
        $results = [];
        $carriers = $this->carrierRepository->findAll();

        foreach ($carriers as $carrier) {
            if ($carrier->status !== CarrierStatus::ATIVA) {
                continue;
            }

            $table = $this->freightTableRepository->findActiveByCarrierAndRoute(
                $quotation->companyId,
                $carrier->id,
                $quotation->originCity,
                $quotation->destinationCity,
                $quotation->destinationState,
            );

            if (! $table) {
                continue;
            }

            $route = null;
            foreach ($table->routes as $r) {
                if (TextMatch::normalize($r['city']) === TextMatch::normalize($quotation->destinationCity)) {
                    $route = $r;
                    break;
                }
            }

            if (! $route) {
                continue;
            }

            $weightRange = $this->rangeFor($route['weightRanges'], $quotation->billableWeightValue());

            $freightValue = $weightRange ? $weightRange['value'] : 0;
            $deadline = $weightRange ? $weightRange['deadline'] : ($route['deadline'] ?? 1);

            $totalFees = $this->calculateFees($table->fees, $quotation->cargoValue);

            $finalValue = $freightValue + $totalFees;

            // Tabela com valores absurdos (taxa de 100% sobre mercadoria de
            // R$ 99 milhões...) geraria um valor que a coluna não guarda: o
            // INSERT falharia e derrubaria a cotação inteira com erro 500.
            if (round($finalValue, 2) > Quotation::MAX_MONEY) {
                continue;
            }

            $results[] = [
                'carrier_id' => $carrier->id,
                'carrier_name' => $carrier->name,
                'deadline' => $deadline,
                'freight_value' => round($freightValue, 2),
                'fees' => round($totalFees, 2),
                'final_value' => round($finalValue, 2),
                'fees_breakdown' => $this->getFeesBreakdown($table->fees, $quotation->cargoValue),
            ];
        }

        $results = $this->rank($results);

        return $results;
    }

    /**
     * As faixas da tabela são degraus contínuos: escolhe a primeira cujo teto
     * cobre o peso faturável. Comparar contra 'start' criava lacunas (peso 30,5
     * não casava em [0,30] nem em [31,100]) — alcançáveis agora que o peso
     * cubado produz decimais.
     */
    private function rangeFor(array $ranges, float $weight): ?array
    {
        usort($ranges, fn ($a, $b) => $a['end'] <=> $b['end']);

        foreach ($ranges as $range) {
            if ($weight <= $range['end']) {
                return $range;
            }
        }

        return null;
    }

    private function calculateFees(array $fees, float $cargoValue): float
    {
        // `frete_minimo` e `cubagem` não são taxas: o mínimo é regra da
        // transportadora (fora do sistema) e a cubagem já entra no peso
        // faturável. Tabelas antigas podem ter essas linhas; elas são ignoradas.
        $total = 0.0;
        foreach ($fees as $fee) {
            if ($this->ignoredFee((string) ($fee['type'] ?? ''))) {
                continue;
            }

            if (! empty($fee['percentage'])) {
                $total += $cargoValue * ($fee['percentage'] / 100);
            } else {
                $total += $fee['value'] ?? 0;
            }
        }

        return $total;
    }

    private function getFeesBreakdown(array $fees, float $cargoValue): array
    {
        $breakdown = [];
        foreach ($fees as $fee) {
            if ($this->ignoredFee((string) ($fee['type'] ?? ''))) {
                continue;
            }

            if (! empty($fee['percentage'])) {
                $amount = $cargoValue * ($fee['percentage'] / 100);
            } else {
                $amount = $fee['value'] ?? 0;
            }
            $breakdown[] = [
                'type' => $fee['type'],
                'amount' => round($amount, 2),
            ];
        }

        return $breakdown;
    }

    /** Taxas legadas que não devem ser cobradas nem exibidas. */
    private function ignoredFee(string $type): bool
    {
        $normalized = str_replace('_', ' ', TextMatch::normalize($type));

        return in_array($normalized, ['frete minimo', 'cubagem'], true);
    }

    public function rankResults(array $results): array
    {
        return $this->rank($results);
    }

    private function rank(array $results): array
    {
        usort($results, fn ($a, $b) => $a['final_value'] <=> $b['final_value']);

        if (count($results) > 0) {
            $results[0]['best_price'] = true;
        }

        $byDeadline = $results;
        usort($byDeadline, fn ($a, $b) => $a['deadline'] <=> $b['deadline']);
        if (count($byDeadline) > 0) {
            foreach ($results as &$r) {
                if ($r['carrier_id'] === $byDeadline[0]['carrier_id']) {
                    $r['best_deadline'] = true;
                    break;
                }
            }
        }

        $byCB = $results;
        usort($byCB, fn ($a, $b) => ($a['final_value'] / max(1, $a['deadline'])) <=> ($b['final_value'] / max(1, $b['deadline'])));
        if (count($byCB) > 0) {
            foreach ($results as &$r) {
                if ($r['carrier_id'] === $byCB[0]['carrier_id']) {
                    $r['best_cost_benefit'] = true;
                    break;
                }
            }
        }

        return $results;
    }
}
