<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\Carrier;
use App\Domain\Exceptions\CarrierAlreadyRegisteredException;
use App\Domain\Exceptions\CarrierInUseException;

interface CarrierRepository
{
    public function findById(string $id): ?Carrier;

    public function findAll(): array;

    public function findByOrigin(string $city, string $state): array;

    /** Cadastro com a mesma raiz de CNPJ (8 primeiros caracteres) — matriz ou filial. */
    public function findByCnpjRoot(string $cnpj, ?string $exceptId = null): ?Carrier;

    /**
     * Cadastro que já representa esta transportadora: mesma raiz de CNPJ
     * (matriz ou filial), ou mesmo nome num cadastro ainda sem CNPJ.
     */
    public function findDuplicate(string $name, string $cnpj, ?string $exceptId = null, string $legalName = ''): ?Carrier;

    /**
     * Cadastro ainda sem CNPJ (catálogo) cujo nome está contido no nome ou na
     * razão social informados: é ele que deve ser completado, não duplicado.
     */
    public function findIncompleteMatch(string $name, string $legalName = '', ?string $exceptId = null): ?Carrier;

    /**
     * Grava o CNPJ só se o cadastro ainda estiver sem: duas empresas
     * completando ao mesmo tempo não sobrescrevem uma à outra.
     */
    public function claimCnpj(string $id, string $cnpj): bool;

    /**
     * Quanto o cadastro é usado, somando TODAS as empresas — ele é
     * compartilhado, então o que uma empresa faz nele afeta as outras.
     *
     * @return array{freight_tables:int, quotation_results:int, contracts:int, credentials:int}
     */
    public function usage(string $id): array;

    /** Registros de OUTRAS empresas que usam a transportadora (tabelas, cotações, contratos, integrações). */
    public function usageByOtherCompanies(string $id, string $companyId): int;

    /** @throws CarrierAlreadyRegisteredException o banco recusou por duplicidade */
    public function save(Carrier $carrier): void;

    /** @throws CarrierInUseException */
    public function delete(string $id): void;
}
