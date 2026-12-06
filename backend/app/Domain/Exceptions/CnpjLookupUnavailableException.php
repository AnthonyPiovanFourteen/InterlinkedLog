<?php

namespace App\Domain\Exceptions;

class CnpjLookupUnavailableException extends \DomainException
{
    public function __construct()
    {
        parent::__construct('Consulta de CNPJ indisponível no momento — preencha os dados manualmente');
    }
}
