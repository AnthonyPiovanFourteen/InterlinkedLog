<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\SupportConversation as ConversationEntity;
use App\Domain\Entities\SupportMessage as MessageEntity;
use App\Domain\Repositories\SupportConversationRepository;
use App\Models\SupportAiTurn;
use App\Models\SupportConversation;
use App\Models\SupportMessage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class EloquentSupportConversationRepository implements SupportConversationRepository
{
    public function findById(string $id): ?ConversationEntity
    {
        $model = SupportConversation::with('user:id,name')->find($id);

        return $model ? $this->toEntity($model) : null;
    }

    public function findOpenForUser(string $companyId, string $userId): ?ConversationEntity
    {
        $model = SupportConversation::where('company_id', $companyId)
            ->where('user_id', $userId)
            ->where('status', '!=', ConversationEntity::STATUS_ENCERRADA)
            ->orderByDesc('last_message_at')
            ->first();

        return $model ? $this->toEntity($model) : null;
    }

    public function findByCompany(string $companyId, array $filters = []): array
    {
        $query = SupportConversation::with('user:id,name')
            ->where('company_id', $companyId)
            ->orderByDesc('last_message_at')
            ->limit(200);

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }
        if (! empty($filters['visible_to'])) {
            $query->where('user_id', $filters['visible_to']);
        }

        return $query->get()->map(fn ($m) => $this->toEntity($m))->all();
    }

    public function save(ConversationEntity $conversation): ConversationEntity
    {
        $id = $conversation->id ?? Str::orderedUuid()->toString();

        SupportConversation::updateOrCreate(['id' => $id], [
            'id' => $id,
            'company_id' => $conversation->companyId,
            'user_id' => $conversation->userId,
            'status' => $conversation->status,
            'awaiting_reply' => $conversation->awaitingReply,
            'last_message_at' => $conversation->lastMessageAt ?? now(),
        ]);

        return $this->findById($id);
    }

    public function changeStatus(string $id, string $status, ?array $from = null): bool
    {
        return SupportConversation::whereKey($id)
            ->when($from !== null, fn ($q) => $q->whereIn('status', $from))
            ->update(['status' => $status, 'updated_at' => now()]) === 1;
    }

    public function refreshAwaiting(string $id, ?string $lastMessageAt = null): void
    {
        // Num único UPDATE: calcular antes e gravar depois deixaria uma
        // resposta que termina junto com uma mensagem nova apagar o
        // "digitando..." dela.
        SupportConversation::whereKey($id)->update(array_filter([
            'awaiting_reply' => DB::raw(
                "(status = '".ConversationEntity::STATUS_IA."' AND EXISTS (SELECT 1 FROM support_messages m"
                .' WHERE m.conversation_id = support_conversations.id AND m.needs_reply))'
            ),
            'last_message_at' => $lastMessageAt,
            'updated_at' => now(),
        ], fn ($v) => $v !== null));
    }

    public function completeReply(string $userMessageId, ?MessageEntity $reply, array $transcript = []): bool
    {
        return DB::transaction(function () use ($userMessageId, $reply, $transcript) {
            // Trava a linha: duas execuções do mesmo job não respondem as duas.
            $message = SupportMessage::whereKey($userMessageId)->lockForUpdate()->first();
            if (! $message || ! $message->needs_reply) {
                return false;
            }

            if ($reply) {
                $this->addMessage($reply);
            }
            if ($transcript !== []) {
                $this->appendTranscript($message->conversation_id, $transcript);
            }
            $message->update(['needs_reply' => false]);

            return true;
        });
    }

    public function countUserMessages(string $conversationId): int
    {
        return SupportMessage::where('conversation_id', $conversationId)
            ->where('author', MessageEntity::AUTHOR_USUARIO)
            ->count();
    }

    public function addMessage(MessageEntity $message): MessageEntity
    {
        $model = SupportMessage::create([
            'id' => $message->id ?? Str::orderedUuid()->toString(),
            'conversation_id' => $message->conversationId,
            'company_id' => $message->companyId,
            'author' => $message->author,
            'body' => $message->body,
            'needs_reply' => $message->needsReply,
            'created_at' => now(),
        ]);

        return $this->toMessageEntity($model);
    }

    public function messages(string $conversationId): array
    {
        return SupportMessage::where('conversation_id', $conversationId)
            ->orderBy('created_at')
            ->orderBy('id')
            ->get()
            ->map(fn ($m) => $this->toMessageEntity($m))
            ->all();
    }

    public function findMessage(string $id): ?MessageEntity
    {
        $model = SupportMessage::find($id);

        return $model ? $this->toMessageEntity($model) : null;
    }

    public function lastMessage(string $conversationId, ?string $author = null): ?MessageEntity
    {
        $model = SupportMessage::where('conversation_id', $conversationId)
            ->when($author !== null, fn ($q) => $q->where('author', $author))
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->first();

        return $model ? $this->toMessageEntity($model) : null;
    }

    public function transcript(string $conversationId, ?int $last = null): array
    {
        $turns = SupportAiTurn::where('conversation_id', $conversationId)
            ->when($last !== null, fn ($q) => $q->orderByDesc('id')->limit($last), fn ($q) => $q->orderBy('id'))
            ->get();

        return ($last !== null ? $turns->reverse() : $turns)
            ->map(fn (SupportAiTurn $t) => $t->content)
            ->values()
            ->all();
    }

    public function appendTranscript(string $conversationId, array $messages): void
    {
        // As mensagens de uma troca entram juntas: uma chamada de ferramenta
        // sem a resposta dela deixaria a conversa inválida para a próxima.
        DB::transaction(function () use ($conversationId, $messages) {
            foreach ($messages as $message) {
                SupportAiTurn::create([
                    'conversation_id' => $conversationId,
                    'role' => (string) ($message['role'] ?? ''),
                    'content' => $message,
                ]);
            }
        });
    }

    private function toEntity(SupportConversation $model): ConversationEntity
    {
        return new ConversationEntity(
            id: $model->id,
            companyId: $model->company_id,
            userId: $model->user_id,
            status: $model->status,
            awaitingReply: (bool) $model->awaiting_reply,
            lastMessageAt: $model->last_message_at?->toIso8601String(),
            createdAt: $model->created_at?->toIso8601String() ?? '',
            userName: $model->user?->name,
        );
    }

    private function toMessageEntity(SupportMessage $model): MessageEntity
    {
        return new MessageEntity(
            id: $model->id,
            conversationId: $model->conversation_id,
            companyId: $model->company_id,
            author: $model->author,
            body: $model->body,
            createdAt: $model->created_at?->toIso8601String() ?? '',
            needsReply: (bool) $model->needs_reply,
        );
    }
}
