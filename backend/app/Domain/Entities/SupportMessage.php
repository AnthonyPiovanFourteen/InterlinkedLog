<?php

namespace App\Domain\Entities;

class SupportMessage
{
    public const AUTHOR_USUARIO = 'usuario';

    public const AUTHOR_ASSISTENTE = 'assistente';

    /** Administrador da empresa respondendo uma conversa que a IA passou. */
    public const AUTHOR_ATENDENTE = 'atendente';

    public function __construct(
        public readonly ?string $id,
        public readonly string $conversationId,
        public readonly string $companyId,
        public readonly string $author,
        public readonly string $body,
        public readonly string $createdAt = '',
        /** Mensagem do usuário à espera da resposta da IA. */
        public readonly bool $needsReply = false,
    ) {}
}
