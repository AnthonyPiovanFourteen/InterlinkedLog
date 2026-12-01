<?php

namespace App\Domain\Exceptions;

/**
 * O banco recusou o cadastro por duplicidade (índices do cadastro único):
 * outra requisição gravou a mesma transportadora entre a checagem e o insert.
 */
class CarrierAlreadyRegisteredException extends \DomainException
{
    public function __construct()
    {
        parent::__construct('Transportadora já está no cadastro único');
    }
}
