<?php

namespace App\Application\UseCases\FiscalDocument;

use App\Domain\Entities\FiscalDocument;
use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\FiscalDocumentRepository;
use DomainException;
use Illuminate\Support\Str;

class StoreFiscalDocumentUseCase
{
    public function __construct(
        private FiscalDocumentRepository $documents,
        private ContractRepository $contracts,
    ) {}

    /** @param array<string, mixed> $parsed */
    public function execute(
        string $companyId,
        string $userId,
        string $type,
        string $xmlPath,
        string $xmlName,
        ?string $contractId,
        array $parsed,
    ): FiscalDocument {
        if (! in_array($type, [FiscalDocument::TYPE_NFE, FiscalDocument::TYPE_CTE], true)) {
            throw new DomainException('Tipo de documento fiscal inválido');
        }

        if ($contractId !== null) {
            $contract = $this->contracts->findById($contractId);
            if (! $contract || $contract->companyId !== $companyId) {
                throw new DomainException('Contrato não encontrado nesta empresa');
            }
        }

        if ($this->documents->existsByKey($companyId, $type, (string) $parsed['access_key'])) {
            throw new DomainException('Este documento já foi importado');
        }

        $document = new FiscalDocument(
            id: Str::orderedUuid()->toString(),
            companyId: $companyId,
            contractId: $contractId,
            type: $type,
            accessKey: (string) $parsed['access_key'],
            series: $parsed['series'] ?? null,
            number: $parsed['number'] ?? null,
            issuedAt: $parsed['issued_at'] ?? null,
            status: $parsed['status'] ?? FiscalDocument::STATUS_UNKNOWN,
            issuerCnpj: $parsed['issuer_cnpj'] ?? null,
            issuerName: $parsed['issuer_name'] ?? null,
            recipientCnpj: $parsed['recipient_cnpj'] ?? null,
            recipientName: $parsed['recipient_name'] ?? null,
            totalValue: isset($parsed['total_value']) ? (float) $parsed['total_value'] : null,
            weight: isset($parsed['weight']) ? (float) $parsed['weight'] : null,
            volume: isset($parsed['volume']) ? (float) $parsed['volume'] : null,
            itemCount: isset($parsed['item_count']) ? (int) $parsed['item_count'] : null,
            nfeKeys: $parsed['nfe_keys'] ?? [],
            xmlPath: $xmlPath,
            xmlName: $xmlName,
            notes: null,
            uploadedBy: $userId,
        );

        $this->documents->save($document);

        return $this->documents->findById($document->id) ?? $document;
    }
}
