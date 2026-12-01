<?php

namespace App\Domain\Services;

use App\Domain\Exceptions\CnpjLookupUnavailableException;

/**
 * Dados públicos do CNPJ na Receita Federal, para preencher o cadastro de
 * transportadora sem digitação (e sem erro de digitação).
 */
interface CnpjLookupService
{
    /**
     * Null quando o CNPJ não existe na base.
     *
     * @return array{cnpj:string, legal_name:string, trade_name:string, city:string, uf:string, phone:string, email:string, situation:string}|null
     *
     * @throws CnpjLookupUnavailableException
     */
    public function lookup(string $cnpj): ?array;
}
