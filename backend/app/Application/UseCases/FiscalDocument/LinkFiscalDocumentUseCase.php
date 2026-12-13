<?php

namespace App\Application\UseCases\FiscalDocument;

use App\Domain\Entities\FiscalDocument;
use App\Domain\Exceptions\FiscalDocumentNotFoundException;
use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\FiscalDocumentRepository;
use DomainException;

class LinkFiscalDocumentUseCase
{
    public function __construct(
        private FiscalDocumentRepository $documents,
        private ContractRepository $contracts,
    ) {}

    public function execute(string $documentId, string $companyId, ?string $contractId): FiscalDocument
    {
        $document = $this->documents->findById($documentId);
        if (! $document || $document->companyId !== $companyId) {
            throw new FiscalDocumentNotFoundException;
        }

        if ($contractId !== null) {
            $contract = $this->contracts->findById($contractId);
            if (! $contract || $contract->companyId !== $companyId) {
                throw new DomainException('Contrato não encontrado nesta empresa');
            }
        }

        $updated = $document->withContract($contractId, now()->toIso8601String());
        $this->documents->save($updated);

        return $this->documents->findById($documentId) ?? $updated;
    }
}
