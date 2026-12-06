<?php

namespace App\Domain\Entities;

/** Conversa de um usuário com o assistente de IA, dentro da plataforma. */
class SupportConversation
{
    public const STATUS_IA = 'ia';

    /** A IA passou para o administrador da empresa responder. */
    public const STATUS_HUMANO = 'humano';

    public const STATUS_ENCERRADA = 'encerrada';

    public function __construct(
        public readonly ?string $id,
        public readonly string $companyId,
        public readonly ?string $userId,
        public readonly string $status = self::STATUS_IA,
        public readonly bool $awaitingReply = false,
        public readonly ?string $lastMessageAt = null,
        public readonly string $createdAt = '',
        /** Nome de quem abriu o chat, para a caixa do administrador. */
        public readonly ?string $userName = null,
    ) {}

    /**
     * Conversa com a IA parada há mais de um dia: a próxima mensagem abre
     * outra. Mantém limitada a transcrição reenviada ao modelo a cada turno.
     * Conversa esperando o administrador não expira sozinha.
     */
    public function isStale(\DateTimeInterface $now): bool
    {
        return $this->status === self::STATUS_IA
            && $this->lastMessageAt !== null
            && strtotime($this->lastMessageAt) < $now->getTimestamp() - 86400;
    }
}
