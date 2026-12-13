<?php

namespace App\Domain\Exceptions;

use RuntimeException;

class FiscalDocumentNotFoundException extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('Documento fiscal não encontrado');
    }
}
