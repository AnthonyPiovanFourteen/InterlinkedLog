<?php

namespace App\Domain\Entities;

/** Resposta do assistente a uma mensagem do chat. */
class SupportReply
{
    /**
     * @param  bool  $handoff  a conversa passou para o administrador
     * @param  array<int, array<string, mixed>>  $transcript  troca com o modelo a guardar junto com a resposta
     * @param  bool  $acted  alguma ferramenta criou algo (cotação, contratação): a resposta precisa chegar a alguém
     */
    public function __construct(
        public readonly string $text,
        public readonly bool $handoff = false,
        public readonly array $transcript = [],
        public readonly bool $acted = false,
    ) {}
}
