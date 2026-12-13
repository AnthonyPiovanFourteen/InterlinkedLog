<?php

namespace App\Domain\Exceptions;

use RuntimeException;

class CarrierInvoiceNotFoundException extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('Fatura não encontrada');
    }
}
