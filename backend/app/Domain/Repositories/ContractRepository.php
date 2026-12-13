<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\Contract;

interface ContractRepository
{
    public function findById(string $id): ?Contract;

    public function findByCompany(string $companyId, array $filters = []): array;

    /** Busca por id, documento, NF ou CT-e sem depender de request/tenant. */
    public function findForCompanyByIdentifiers(string $companyId, array $filters): ?Contract;

    public function save(Contract $contract): void;
}
