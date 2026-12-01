<?php

namespace App\Domain\Exceptions;

/** O banco recusou excluir: a transportadora ainda é referenciada (FK restrita). */
class CarrierInUseException extends \DomainException
{
    public function __construct()
    {
        parent::__construct('Transportadora em uso');
    }
}
