<?php

namespace App\Domain\Repositories;

use App\Domain\Entities\SupportConversation;
use App\Domain\Entities\SupportMessage;

interface SupportConversationRepository
{
    public function findById(string $id): ?SupportConversation;

    /** Conversa ainda não encerrada do usuário (no máximo uma). */
    public function findOpenForUser(string $companyId, string $userId): ?SupportConversation;

    /**
     * visible_to: usuário comum vê só as próprias conversas; o administrador
     * vê todas as da empresa.
     *
     * @param  array{status?: string, visible_to?: string}  $filters
     * @return SupportConversation[]
     */
    public function findByCompany(string $companyId, array $filters = []): array;

    /** Cria a conversa. Mudanças depois disso usam os métodos pontuais abaixo. */
    public function save(SupportConversation $conversation): SupportConversation;

    /**
     * Muda o status só se o atual estiver em $from (null = qualquer um).
     * Atualização pontual e condicional: uma leitura antiga não sobrescreve o
     * que outro processo (job, administrador) mudou nesse meio tempo.
     *
     * @param  string[]|null  $from
     */
    public function changeStatus(string $id, string $status, ?array $from = null): bool;

    /**
     * Recalcula "IA respondendo": a conversa está com a IA e alguma mensagem
     * do usuário ainda espera resposta. Com $lastMessageAt, atualiza também a
     * hora da última mensagem.
     */
    public function refreshAwaiting(string $id, ?string $lastMessageAt = null): void;

    /**
     * Fecha a espera de uma mensagem do usuário, numa transação: grava a
     * resposta (se houver) e a troca com o modelo, e marca a mensagem como
     * tratada. Devolve false se outra execução já tinha tratado a mensagem.
     *
     * @param  array<int, array<string, mixed>>  $transcript
     */
    public function completeReply(string $userMessageId, ?SupportMessage $reply, array $transcript = []): bool;

    /** Quantas mensagens o usuário já mandou na conversa. */
    public function countUserMessages(string $conversationId): int;

    public function addMessage(SupportMessage $message): SupportMessage;

    /** @return SupportMessage[] em ordem de chegada */
    public function messages(string $conversationId): array;

    public function findMessage(string $id): ?SupportMessage;

    /** Última mensagem da conversa, ou a última de um autor. */
    public function lastMessage(string $conversationId, ?string $author = null): ?SupportMessage;

    /**
     * Mensagens trocadas com o modelo, em ordem; com $last, só as últimas.
     *
     * @return array<int, array<string, mixed>>
     */
    public function transcript(string $conversationId, ?int $last = null): array;

    /** @param  array<int, array<string, mixed>>  $messages */
    public function appendTranscript(string $conversationId, array $messages): void;
}
