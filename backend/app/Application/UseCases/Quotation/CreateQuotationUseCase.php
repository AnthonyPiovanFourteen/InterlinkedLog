<?php

namespace App\Application\UseCases\Quotation;

use App\Domain\Entities\Quotation;
use App\Domain\Entities\QuotationGatewayAttempt;
use App\Domain\Entities\QuotationItem;
use App\Domain\Exceptions\CepLookupUnavailableException;
use App\Domain\Exceptions\CepNotFoundException;
use App\Domain\Repositories\CarrierCredentialRepository;
use App\Domain\Repositories\CompanyRepository;
use App\Domain\Repositories\QuotationGatewayAttemptRepository;
use App\Domain\Repositories\QuotationRepository;
use App\Domain\Services\QuotationEngineService;
use App\Jobs\QuoteCarrierJob;
use Illuminate\Support\Str;

/**
 * Cotação a partir dos dados da NF: as tabelas da empresa respondem na hora,
 * as APIs de transportadora vão para a fila. Usado pela tela de cotação e pelo
 * atendimento com IA.
 */
class CreateQuotationUseCase
{
    public function __construct(
        private QuotationRepository $repository,
        private QuotationEngineService $engine,
        private CarrierCredentialRepository $credentialRepository,
        private QuotationGatewayAttemptRepository $attemptRepository,
        private CompanyRepository $companies,
    ) {}

    /**
     * @param  array<string, mixed>  $data
     *
     * @throws CepNotFoundException
     * @throws CepLookupUnavailableException
     */
    public function execute(string $companyId, string $userId, array $data): Quotation
    {
        $originCity = $this->engine->cepToCity((string) $data['origin_cep']);
        $destCity = $this->engine->cepToCity((string) $data['destination_cep']);

        $cubageFactor = (float) config('quotation.cubage_factor', 300);
        $items = [];
        $itemWeight = 0.0;
        $itemVolume = 0.0;
        $itemValue = 0.0;
        $itemBoxes = 0;

        foreach (($data['items'] ?? []) as $row) {
            $quantity = (float) ($row['quantity'] ?? 1);
            $unitValue = (float) ($row['unit_value'] ?? 0);
            $unitWeight = (float) ($row['weight'] ?? 0);
            $unitVolume = (float) ($row['volume'] ?? 0);
            $width = isset($row['width']) && $row['width'] !== '' ? (float) $row['width'] : null;
            $height = isset($row['height']) && $row['height'] !== '' ? (float) $row['height'] : null;
            $depth = isset($row['depth']) && $row['depth'] !== '' ? (float) $row['depth'] : null;

            if ($unitVolume <= 0 && $width !== null && $height !== null && $depth !== null) {
                $unitVolume = $width * $height * $depth;
            }

            $itemCubage = round($unitVolume * $quantity * $cubageFactor, 3);

            $items[] = new QuotationItem(
                id: null,
                description: trim((string) ($row['description'] ?? 'Carga')),
                productCode: isset($row['product_code']) && trim((string) $row['product_code']) !== ''
                    ? trim((string) $row['product_code']) : null,
                productClass: isset($row['product_class']) && trim((string) $row['product_class']) !== ''
                    ? trim((string) $row['product_class']) : null,
                quantity: $quantity,
                unitValue: $unitValue,
                weight: $unitWeight,
                volume: $unitVolume,
                width: $width,
                height: $height,
                depth: $depth,
                cubageWeight: $itemCubage,
                notes: isset($row['notes']) && trim((string) $row['notes']) !== ''
                    ? trim((string) $row['notes']) : null,
            );

            $itemWeight += $quantity * $unitWeight;
            $itemVolume += $quantity * $unitVolume;
            $itemValue += $quantity * $unitValue;
            $itemBoxes += (int) ceil($quantity);
        }

        $hasItems = $items !== [];
        $weight = $hasItems ? round($itemWeight, 2) : (float) $data['weight'];
        $boxes = $hasItems ? max(1, $itemBoxes) : (int) $data['boxes'];
        $volume = $hasItems ? round($itemVolume, 3) : (float) $data['volume'];
        $cargoValue = $hasItems ? round($itemValue, 2) : (float) $data['cargo_value'];
        $cubageWeight = round($volume * $cubageFactor, 2);
        // O cubo só entra no preço quando a cotação veio de itens com
        // dimensões; cotações antigas continuam usando o peso informado.
        $billableWeight = $hasItems ? max($weight, $cubageWeight) : $weight;

        $company = $this->companies->findById($companyId);
        $validityDays = $company !== null ? $company->quotationValidityDays : 7;

        $quotation = Quotation::create(
            id: Str::orderedUuid()->toString(),
            companyId: $companyId, userId: $userId,
            nfNumber: (string) $data['nf_number'],
            senderCnpj: (string) $data['sender_cnpj'],
            receiverCnpj: (string) $data['receiver_cnpj'],
            originCep: (string) $data['origin_cep'],
            destinationCep: (string) $data['destination_cep'],
            originCity: $originCity[0],
            destinationCity: $destCity[0],
            destinationState: $destCity[1],
            weight: $weight,
            boxes: $boxes,
            volume: $volume,
            cargoValue: $cargoValue,
            validUntil: now(config('app.local_timezone'))->addDays($validityDays)->format('Y-m-d'),
            quoteNumber: $this->nextQuoteNumber($companyId),
            collectionDate: $data['collection_date'] ?? null,
            modal: $data['modal'] ?? null,
            operationType: $data['operation_type'] ?? null,
            freightCondition: $data['freight_condition'] ?? null,
            originStreet: $data['origin_street'] ?? null,
            originNumber: $data['origin_number'] ?? null,
            originComplement: $data['origin_complement'] ?? null,
            originDistrict: $data['origin_district'] ?? null,
            destinationStreet: $data['destination_street'] ?? null,
            destinationNumber: $data['destination_number'] ?? null,
            destinationComplement: $data['destination_complement'] ?? null,
            destinationDistrict: $data['destination_district'] ?? null,
            cubageFactor: $cubageFactor,
            cubageWeight: $cubageWeight,
            billableWeight: $billableWeight,
            items: $items,
        );

        $results = $this->engine->process($quotation);
        $quotation = $quotation->withResults($results, now()->toIso8601String());

        $this->repository->save($quotation);
        $quotation = $this->repository->findById($quotation->id) ?? $quotation;
        // Recarrega para obter os IDs dos itens, mas mantém os flags de
        // melhor preço/prazo/custo-benefício calculados pelo motor no retorno.
        $quotation = $quotation->withResults(
            $this->engine->rankResults($quotation->results),
            now()->toIso8601String(),
        );

        // As tabelas locais já responderam (são consulta em banco). As APIs vão
        // para a fila: cada transportadora num job próprio, aparecendo na tela
        // conforme respondem.
        $this->dispatchCarrierQuotes($companyId, $quotation->id);

        return $quotation;
    }

    private function nextQuoteNumber(string $companyId): string
    {
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $candidate = 'COT-'.now(config('app.local_timezone'))->format('Ymd').'-'.strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
            if (! $this->repository->existsByQuoteNumber($companyId, $candidate)) {
                return $candidate;
            }
        }

        return 'COT-'.now(config('app.local_timezone'))->format('YmdHis');
    }

    private function dispatchCarrierQuotes(string $companyId, string $quotationId): void
    {
        $credentials = $this->credentialRepository->activeForCompany($companyId);

        if ($credentials === []) {
            return;
        }

        $dispatched = [];

        foreach ($credentials as $credential) {
            if (in_array($credential->gateway, $dispatched, true)) {
                continue;
            }
            $dispatched[] = $credential->gateway;

            $this->attemptRepository->save(new QuotationGatewayAttempt(
                id: null,
                quotationId: $quotationId,
                gateway: $credential->gateway,
                status: QuotationGatewayAttempt::PENDING,
            ));

            QuoteCarrierJob::dispatch($companyId, $quotationId, $credential->gateway);
        }
    }
}
