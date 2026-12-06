<?php

namespace App\Http\Controllers\Api;

use App\Application\UseCases\Support\SendChatMessageUseCase;
use App\Domain\Entities\Role;
use App\Domain\Entities\SupportConversation;
use App\Domain\Entities\SupportMessage;
use App\Domain\Repositories\SupportConversationRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;

/**
 * Chat com IA dentro da plataforma. Cada usuário tem a própria conversa com o
 * assistente; quando a IA passa a conversa, o administrador da empresa
 * responde pela caixa de conversas.
 */
class SupportController extends Controller
{
    public function __construct(
        private SupportConversationRepository $conversations,
        private SendChatMessageUseCase $chat,
    ) {}

    /** Conversa aberta do usuário logado, ou null para começar uma. */
    public function current(Request $request): JsonResponse
    {
        $open = $this->conversations->findOpenForUser(
            $request->attributes->get('company_id'),
            $request->attributes->get('user_id'),
        );

        // Parada há um dia com a IA: a tela começa em branco e a próxima
        // mensagem abre outra (o caso de uso encerra a antiga).
        return response()->json(['data' => $open && ! $open->isStale(now()) ? $this->withMessages($open) : null]);
    }

    /** Mensagens por minuto de cada usuário: cada uma gasta chamadas ao provedor de IA. */
    public const MESSAGES_PER_MINUTE = 12;

    public function send(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), ['message' => 'required|string|max:2000']);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        // Aqui, e não no middleware de throttle: lá ainda não há usuário
        // autenticado. Os planos gratuitos de IA limitam por minuto.
        $key = 'chat:'.$request->attributes->get('user_id');
        if (RateLimiter::tooManyAttempts($key, self::MESSAGES_PER_MINUTE)) {
            return response()->json([
                'message' => 'Muitas mensagens seguidas. Aguarde '.RateLimiter::availableIn($key).' segundos.',
            ], 429);
        }
        RateLimiter::hit($key, 60);

        $conversation = $this->chat->execute(
            $request->attributes->get('company_id'),
            $request->attributes->get('user_id'),
            trim($request->input('message')),
        );

        return response()->json(['data' => $this->withMessages($conversation)], 201);
    }

    /** "Nova conversa": encerra a atual; a próxima mensagem começa outra. */
    public function startOver(Request $request): JsonResponse
    {
        $this->chat->startOver($request->attributes->get('company_id'), $request->attributes->get('user_id'));

        return response()->json(['data' => null]);
    }

    /** Administrador vê as conversas da empresa; usuário comum, só as dele. */
    public function index(Request $request): JsonResponse
    {
        $request->validate(['status' => 'sometimes|nullable|string|in:'.implode(',', $this->statuses())]);

        $conversations = $this->conversations->findByCompany($request->attributes->get('company_id'), array_filter([
            'status' => $request->query('status'),
            'visible_to' => $this->isAdmin($request) ? null : $request->attributes->get('user_id'),
        ]));

        return response()->json(['data' => array_map(fn (SupportConversation $c) => array_merge(
            $this->conversation($c),
            ['last_message' => $this->message($this->conversations->lastMessage($c->id))],
        ), $conversations)]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $conversation = $this->visible($request, $id);
        if (! $conversation) {
            return response()->json(['message' => 'Conversa não encontrada'], 404);
        }

        return response()->json(['data' => $this->withMessages($conversation)]);
    }

    /** Resposta do administrador. Responder é assumir a conversa. */
    public function reply(Request $request, string $id): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }
        $conversation = $this->visible($request, $id);
        if (! $conversation) {
            return response()->json(['message' => 'Conversa não encontrada'], 404);
        }

        $validator = Validator::make($request->all(), ['message' => 'required|string|max:4000']);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }
        // Assume primeiro, de forma condicional: se o usuário encerrou a
        // conversa nesse meio tempo, a resposta não entra numa conversa que
        // ele não vê mais.
        $took = $this->conversations->changeStatus($conversation->id, SupportConversation::STATUS_HUMANO, [
            SupportConversation::STATUS_IA, SupportConversation::STATUS_HUMANO,
        ]);
        if (! $took) {
            return response()->json(['message' => 'Conversa encerrada'], 422);
        }

        $text = trim($request->input('message'));
        $this->conversations->addMessage(new SupportMessage(
            id: null,
            conversationId: $conversation->id,
            companyId: $conversation->companyId,
            author: SupportMessage::AUTHOR_ATENDENTE,
            body: $text,
        ));
        // Na transcrição, para a IA saber o que o administrador respondeu se
        // a conversa voltar para ela.
        $this->conversations->appendTranscript($conversation->id, [
            ['role' => 'assistant', 'content' => "(resposta do administrador da empresa)\n{$text}"],
        ]);
        $this->conversations->refreshAwaiting($conversation->id, now()->toIso8601String());

        return response()->json(['data' => $this->withMessages($this->conversations->findById($conversation->id))], 201);
    }

    /** Administrador assume, devolve para a IA ou encerra. */
    public function update(Request $request, string $id): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }
        $conversation = $this->visible($request, $id);
        if (! $conversation) {
            return response()->json(['message' => 'Conversa não encontrada'], 404);
        }

        $validator = Validator::make($request->all(), ['status' => 'required|string|in:'.implode(',', $this->statuses())]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        // Reabrir uma conversa encerrada criaria uma segunda conversa aberta
        // para o mesmo usuário. Condicional no próprio UPDATE: vale também se
        // o usuário clicar em "Nova conversa" entre a leitura e a gravação.
        $status = $request->input('status');
        $changed = $status === SupportConversation::STATUS_ENCERRADA
            ? $this->conversations->changeStatus($conversation->id, $status)
            : $this->conversations->changeStatus($conversation->id, $status, [
                SupportConversation::STATUS_IA, SupportConversation::STATUS_HUMANO,
            ]);
        if (! $changed) {
            return response()->json(['message' => 'Conversa encerrada não pode ser reaberta'], 422);
        }
        $this->conversations->refreshAwaiting($conversation->id);

        return response()->json(['data' => $this->conversation($this->conversations->findById($conversation->id))]);
    }

    private function isAdmin(Request $request): bool
    {
        return $request->attributes->get('user_role') === Role::ADMIN;
    }

    /** @return string[] */
    private function statuses(): array
    {
        return [SupportConversation::STATUS_IA, SupportConversation::STATUS_HUMANO, SupportConversation::STATUS_ENCERRADA];
    }

    /** Conversa da empresa e visível para quem pede: a dele, ou qualquer uma para o administrador. */
    private function visible(Request $request, string $id): ?SupportConversation
    {
        $conversation = $this->conversations->findById($id);

        if (! $conversation || $conversation->companyId !== $request->attributes->get('company_id')) {
            return null;
        }

        return $this->isAdmin($request) || $conversation->userId === $request->attributes->get('user_id')
            ? $conversation
            : null;
    }

    private function withMessages(SupportConversation $conversation): array
    {
        return array_merge($this->conversation($conversation), [
            'messages' => array_map(fn ($m) => $this->message($m), $this->conversations->messages($conversation->id)),
        ]);
    }

    private function conversation(SupportConversation $c): array
    {
        return [
            'id' => $c->id,
            'status' => $c->status,
            'user_id' => $c->userId,
            'user_name' => $c->userName,
            'awaiting_reply' => $c->awaitingReply,
            'last_message_at' => $c->lastMessageAt,
            'created_at' => $c->createdAt,
        ];
    }

    private function message(?SupportMessage $m): ?array
    {
        return $m ? [
            'id' => $m->id,
            'author' => $m->author,
            'body' => $m->body,
            'created_at' => $m->createdAt,
        ] : null;
    }
}
