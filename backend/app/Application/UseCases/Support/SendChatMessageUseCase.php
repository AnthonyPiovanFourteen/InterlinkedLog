<?php

namespace App\Application\UseCases\Support;

use App\Domain\Entities\SupportConversation;
use App\Domain\Entities\SupportMessage;
use App\Domain\Repositories\SupportConversationRepository;
use App\Jobs\AnswerChatMessageJob;
use Illuminate\Support\Facades\Cache;

/**
 * Mensagem do usuário no chat da plataforma: entra na conversa aberta dele
 * (ou numa nova) e, se a conversa está com a IA, a resposta é gerada na fila.
 * Conversa passada ao administrador só recebe a mensagem — quem responde é ele.
 */
class SendChatMessageUseCase
{
    public function __construct(private SupportConversationRepository $conversations) {}

    public function execute(string $companyId, string $userId, string $body): SupportConversation
    {
        // Uma conversa aberta por usuário: duas mensagens enviadas juntas (duas
        // abas) não podem criar duas conversas.
        $conversation = Cache::lock("support_open:{$companyId}:{$userId}", 10)->block(10, function () use ($companyId, $userId, $body) {
            $open = $this->conversations->findOpenForUser($companyId, $userId);

            // Parada há um dia com a IA: começa outra (a transcrição reenviada
            // ao modelo fica limitada).
            if ($open && $open->isStale(now())) {
                $this->conversations->changeStatus($open->id, SupportConversation::STATUS_ENCERRADA);
                $open = null;
            }

            $conversation = $open ?? $this->conversations->save(new SupportConversation(
                id: null,
                companyId: $companyId,
                userId: $userId,
            ));

            $withAi = $conversation->status === SupportConversation::STATUS_IA;
            $message = $this->conversations->addMessage(new SupportMessage(
                id: null,
                conversationId: $conversation->id,
                companyId: $companyId,
                author: SupportMessage::AUTHOR_USUARIO,
                body: $body,
                needsReply: $withAi,
            ));
            // Com o administrador, a mensagem não vai para a IA, mas entra na
            // transcrição: se ele devolver a conversa, a IA sabe o que foi dito.
            if (! $withAi) {
                $this->conversations->appendTranscript($conversation->id, [
                    ['role' => 'user', 'content' => "(mensagem enviada ao administrador)\n{$body}"],
                ]);
            }
            $this->conversations->refreshAwaiting($conversation->id, now()->toIso8601String());

            return [$conversation, $message];
        });
        [$conversation, $message] = $conversation;

        if ($conversation->status === SupportConversation::STATUS_IA) {
            AnswerChatMessageJob::dispatch($companyId, $conversation->id, $message->id);
        }

        return $this->conversations->findById($conversation->id);
    }

    /** "Nova conversa": encerra a aberta; a próxima mensagem começa outra. */
    public function startOver(string $companyId, string $userId): void
    {
        Cache::lock("support_open:{$companyId}:{$userId}", 10)->block(10, function () use ($companyId, $userId) {
            $open = $this->conversations->findOpenForUser($companyId, $userId);
            if ($open) {
                $this->conversations->changeStatus($open->id, SupportConversation::STATUS_ENCERRADA);
                $this->conversations->refreshAwaiting($open->id);
            }
        });
    }
}
