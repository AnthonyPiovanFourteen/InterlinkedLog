<?php

namespace App\Jobs;

use App\Domain\Entities\SupportConversation;
use App\Domain\Entities\SupportMessage;
use App\Domain\Entities\SupportReply;
use App\Domain\Repositories\SupportConversationRepository;
use App\Domain\Services\SupportAssistant;
use App\Domain\Services\TenantContext;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Resposta do assistente a UMA mensagem do chat, fora da request: a IA com
 * ferramentas leva alguns segundos e a tela consulta até chegar.
 *
 * O companyId viaja no payload, como no QuoteCarrierJob: as ferramentas
 * consultam dados da empresa e o worker não tem request para definir o tenant.
 */
class AnswerChatMessageJob implements ShouldQueue
{
    use Queueable;

    /** Novas tentativas só quando a conversa está ocupada (trava). */
    public int $tries = 5;

    /**
     * Qualquer exceção encerra. Se o worker morrer no meio, a nova execução
     * vê a mensagem já tratada (needs_reply) e não responde de novo; uma
     * contratação repetida esbarra na cotação já contratada.
     */
    public int $maxExceptions = 1;

    /**
     * Teto do job. O assistente limita as próprias chamadas a menos que isso
     * (OpenAiCompatibleAssistant::DEADLINE_SECONDS), e a trava da conversa
     * dura o mesmo. Requer pcntl no worker (instalado no Dockerfile).
     */
    public int $timeout = 180;

    public bool $failOnTimeout = true;

    /** Segundos esperando outra resposta da mesma conversa terminar. */
    public int $lockWait = 30;

    public function __construct(
        public string $companyId,
        public string $conversationId,
        public string $messageId,
    ) {}

    public function handle(TenantContext $tenant, SupportConversationRepository $conversations, SupportAssistant $assistant): void
    {
        // Uma resposta por vez na mesma conversa: duas mensagens seguidas
        // gerariam duas chamadas sobre o mesmo histórico, e a transcrição
        // guardada deixaria de ser a que o modelo viu.
        try {
            Cache::lock("support_conversation:{$this->conversationId}", $this->timeout)->block(
                $this->lockWait,
                fn () => $tenant->runAs($this->companyId, fn () => $this->answer($conversations, $assistant)),
            );
        } catch (LockTimeoutException) {
            if ($this->job && $this->job->getConnectionName() !== 'sync') {
                // Na fila de verdade, volta para a fila.
                $this->release(15);
            } else {
                // Na síncrona (sem worker) não há "depois". A conversa segue
                // com a IA, que ainda está terminando a resposta anterior.
                $tenant->runAs($this->companyId, fn () => $this->close(
                    $conversations,
                    'Ainda estou terminando a resposta anterior. Mande esta mensagem de novo em instantes.',
                ));
            }
        }
    }

    /**
     * Falhou de vez (worker morto por timeout, tentativas esgotadas, erro de
     * banco): o usuário recebe um aviso e a conversa vai para o administrador,
     * em vez de ficar em "digitando..." para sempre.
     */
    public function failed(?Throwable $e): void
    {
        $conversations = app(SupportConversationRepository::class);
        app(TenantContext::class)->runAs($this->companyId, function () use ($conversations) {
            if ($conversations->findMessage($this->messageId)?->needsReply) {
                $conversations->changeStatus($this->conversationId, SupportConversation::STATUS_HUMANO, [SupportConversation::STATUS_IA]);
                $this->close($conversations, 'Não consegui responder agora. Passei a conversa para o administrador da empresa.');
            }
            $conversations->refreshAwaiting($this->conversationId);
        });
        Log::error('Chat: resposta não gerada', ['conversation' => $this->conversationId, 'error' => $e?->getMessage()]);
    }

    private function answer(SupportConversationRepository $conversations, SupportAssistant $assistant): void
    {
        $conversation = $conversations->findById($this->conversationId);
        $message = $conversations->findMessage($this->messageId);
        if (! $conversation || ! $message || $message->conversationId !== $conversation->id) {
            return;
        }

        // Já tratada: este job está rodando de novo (worker reiniciado depois
        // de responder). Responder outra vez repetiria cotação e mensagem.
        if (! $message->needsReply) {
            $conversations->refreshAwaiting($conversation->id);

            return;
        }

        // O administrador assumiu (ou a conversa foi encerrada) enquanto a
        // mensagem esperava.
        if ($conversation->status !== SupportConversation::STATUS_IA) {
            $conversations->completeReply($message->id, null);
            $conversations->refreshAwaiting($conversation->id);

            return;
        }

        try {
            $reply = $assistant->answer($conversation, $message->body);
        } catch (Throwable $e) {
            Log::error('Chat: falha ao responder', ['conversation' => $this->conversationId, 'error' => $e->getMessage()]);
            $conversations->changeStatus($conversation->id, SupportConversation::STATUS_HUMANO, [SupportConversation::STATUS_IA]);
            $reply = new SupportReply('Tive um problema para consultar agora. Passei a conversa para o administrador da empresa.', true);
        }

        // A resposta levou alguns segundos: se nesse meio tempo o
        // administrador assumiu ou a conversa foi encerrada, ela não entra —
        // a não ser que uma ferramenta já tenha criado algo (cotação, frete
        // contratado): aí ela é o registro do que foi feito, para o usuário e
        // para o administrador. A transferência feita por esta própria
        // resposta conta como dela.
        $current = $conversations->findById($conversation->id);
        $ours = $current && ($current->status === SupportConversation::STATUS_IA
            || ($reply->handoff && $current->status === SupportConversation::STATUS_HUMANO));
        $deliver = $ours || $reply->acted;

        $conversations->completeReply(
            $message->id,
            $deliver ? new SupportMessage(
                id: null,
                conversationId: $conversation->id,
                companyId: $conversation->companyId,
                author: SupportMessage::AUTHOR_ASSISTENTE,
                body: $reply->text,
            ) : null,
            // Resposta descartada não entra na transcrição (ninguém a viu); a
            // mensagem do usuário entra, para a IA saber o que foi pedido.
            $deliver ? $reply->transcript : array_slice($reply->transcript, 0, 1),
        );
        $conversations->refreshAwaiting($conversation->id, $deliver ? now()->toIso8601String() : null);
    }

    /** Responde a mensagem com um aviso, sem passar pela IA. */
    private function close(SupportConversationRepository $conversations, string $notice): void
    {
        $conversations->completeReply($this->messageId, new SupportMessage(
            id: null,
            conversationId: $this->conversationId,
            companyId: $this->companyId,
            author: SupportMessage::AUTHOR_ASSISTENTE,
            body: $notice,
        ));
        $conversations->refreshAwaiting($this->conversationId, now()->toIso8601String());
    }
}
