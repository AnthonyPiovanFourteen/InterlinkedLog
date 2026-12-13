<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\FiscalDocument;

interface FiscalDocumentRepository
{
    public function findById(string $id): ?FiscalDocument;

    public function findByCompany(string $companyId, array $filters = []): array;

    public function save(FiscalDocument $document): void;

    public function existsByKey(
        string $companyId,
        string $type,
        string $accessKey,
        ?string $exceptId = null,
    ): bool;
}
