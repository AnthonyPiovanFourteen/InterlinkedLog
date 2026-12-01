<?php

namespace App\Application\UseCases\Quotation;

use App\Domain\Entities\Quotation;
use App\Domain\Entities\QuotationGatewayAttempt;
use App\Domain\Exceptions\CepLookupUnavailableException;
use App\Domain\Exceptions\CepNotFoundException;
use App\Domain\Repositories\CarrierCredentialRepository;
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
    ) {}

    /**
     * @param  array{nf_number:string, sender_cnpj:string, receiver_cnpj:string, origin_cep:string, destination_cep:string, weight:float|int|string, boxes:int|string, volume:float|int|string, cargo_value:float|int|string}  $data
     *
     * @throws CepNotFoundException
     * @throws CepLookupUnavailableException
     */
    public function execute(string $companyId, string $userId, array $data): Quotation
    {
        $originCity = $this->engine->cepToCity($data['origin_cep']);
        $destCity = $this->engine->cepToCity($data['destination_cep']);

        $quotation = Quotation::create(
            id: Str::orderedUuid()->toString(),
            companyId: $companyId, userId: $userId,
            nfNumber: $data['nf_number'],
            senderCnpj: $data['sender_cnpj'],
            receiverCnpj: $data['receiver_cnpj'],
            originCep: $data['origin_cep'],
            destinationCep: $data['destination_cep'],
            originCity: $originCity[0],
            destinationCity: $destCity[0],
            destinationState: $destCity[1],
            weight: (float) $data['weight'],
            boxes: (int) $data['boxes'],
            volume: (float) $data['volume'],
            cargoValue: (float) $data['cargo_value'],
            validUntil: now()->addDays(7)->format('Y-m-d'),
        );

        $results = $this->engine->process($quotation);

        $quotation = new Quotation(
            id: $quotation->id, companyId: $quotation->companyId,
            userId: $quotation->userId,
            nfNumber: $quotation->nfNumber, senderCnpj: $quotation->senderCnpj,
            receiverCnpj: $quotation->receiverCnpj,
            originCep: $quotation->originCep, destinationCep: $quotation->destinationCep,
            originCity: $quotation->originCity, destinationCity: $quotation->destinationCity,
            destinationState: $quotation->destinationState,
            weight: $quotation->weight, boxes: $quotation->boxes,
            volume: $quotation->volume, cargoValue: $quotation->cargoValue,
            status: $quotation->status, results: $results,
            validUntil: $quotation->validUntil,
            createdAt: $quotation->createdAt,
            updatedAt: now()->toIso8601String(),
        );

        $this->repository->save($quotation);

        // As tabelas locais já responderam (são consulta em banco). As APIs vão
        // para a fila: cada transportadora num job próprio, aparecendo na tela
        // conforme respondem.
        $this->dispatchCarrierQuotes($companyId, $quotation->id);

        return $quotation;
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
