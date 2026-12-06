<?php

namespace App\Infrastructure\Support;

use RuntimeException;

/** O provedor de IA não respondeu (rede, chave, limite, modelo inexistente). */
class AiProviderException extends RuntimeException {}
