<?php

namespace Tests\Feature;

use App\Domain\Entities\SupportConversation as ConversationEntity;
use App\Domain\Entities\SupportReply;
use App\Domain\Services\SupportAssistant;
use App\Infrastructure\Support\SupportToolbox;
use App\Jobs\AnswerChatMessageJob;
use App\Models\Contract;
use App\Models\Quotation;
use App\Models\SupportAiTurn;
use App\Models\SupportConversation;
use App\Models\SupportMessage;
use App\Models\User;
use Illuminate\Contracts\Queue\Job as QueueJob;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Mockery;

/**
 * Chat com IA dentro da plataforma, respondido aqui pelo assistente por
 * regras (sem LLM_API_KEY): conversa do usuário, passagem para o
 * administrador, permissões e o que acontece quando algo dá errado.
 */
class SupportChatTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['services.llm.api_key' => null]);
    }

    private function send(string $message, ?string $token = null)
    {
        return $this->postJson('/api/v1/support/chat', ['message' => $message], $this->authHeaders($token));
    }

    private function lastUserMessageId(string $conversationId): string
    {
        return SupportMessage::where('conversation_id', $conversationId)->where('author', 'usuario')
            ->orderByDesc('created_at')->orderByDesc('id')->value('id');
    }

    public function test_chat_answers_the_logged_user_with_company_data(): void
    {
        $this->getJson('/api/v1/support/chat', $this->authHeaders())->assertOk()->assertJsonPath('data', null);

        $response = $this->send('qual a situação da nota 000001?')->assertCreated()
            ->assertJsonPath('data.status', 'ia')
            ->assertJsonPath('data.awaiting_reply', false)
            ->assertJsonPath('data.user_name', 'Admin Master')
            ->assertJsonPath('data.messages.0.author', 'usuario')
            ->assertJsonPath('data.messages.1.author', 'assistente');

        $this->assertStringContainsString('NF 000001', $response->json('data.messages.1.body'));
        $this->getJson('/api/v1/support/chat', $this->authHeaders())
            ->assertJsonPath('data.id', $response->json('data.id'))
            ->assertJsonCount(2, 'data.messages');
    }

    public function test_quote_and_contract_through_the_chat(): void
    {
        $quote = $this->send('cotar 17500-000 para 86020-000, 30 kg, R$ 2.500,00')->json('data.messages.1.body');
        $this->assertStringContainsString('Marília → Londrina/PR', $quote);
        $this->assertStringContainsString('contratar 1', $quote);

        $before = Contract::count();
        $done = $this->send('contratar 1')->json('data.messages.3.body');

        $this->assertStringContainsString('Frete contratado', $done);
        $this->assertSame($before + 1, Contract::count());
        // Repetir não contrata de novo: a cotação usada sai da memória do chat.
        $this->assertStringContainsString('Não encontrei essa opção', $this->send('contratar 1')->json('data.messages.5.body'));
        $this->assertSame($before + 1, Contract::count());
    }

    public function test_chat_refuses_a_quote_that_expired_before_contracting(): void
    {
        $this->send('cotar 17500-000 para 86020-000, 30 kg, R$ 2.500,00');
        // Virou o dia entre a cotação e o "contratar 1".
        Quotation::where('nf_number', 'like', 'CHAT-%')->update(['valid_until' => now('America/Sao_Paulo')->subDay()->toDateString()]);

        $before = Contract::count();
        $reply = $this->send('contratar 1')->assertCreated()->json('data.messages.3.body');

        $this->assertStringContainsString('não está mais válida', $reply);
        $this->assertSame($before, Contract::count());
    }

    public function test_user_keeps_a_single_open_conversation(): void
    {
        $first = $this->send('oi')->json('data.id');
        $second = $this->send('NF 000001')->json('data.id');

        $this->assertSame($first, $second);
        $this->assertSame(1, SupportConversation::count());
        $this->assertSame(4, SupportMessage::where('conversation_id', $first)->count());
    }

    public function test_new_conversation_closes_the_current_one(): void
    {
        $first = $this->send('oi')->json('data.id');

        $this->postJson('/api/v1/support/chat/new', [], $this->authHeaders())->assertOk();
        $this->getJson('/api/v1/support/chat', $this->authHeaders())->assertJsonPath('data', null);
        $this->assertSame('encerrada', SupportConversation::find($first)->status);

        $this->assertNotSame($first, $this->send('oi de novo')->json('data.id'));
    }

    public function test_conversation_idle_for_a_day_with_the_ai_starts_over(): void
    {
        $old = $this->send('oi')->json('data.id');
        SupportConversation::whereKey($old)->update(['last_message_at' => now()->subHours(25)]);

        // A tela já começa em branco; a próxima mensagem encerra a antiga.
        $this->getJson('/api/v1/support/chat', $this->authHeaders())->assertJsonPath('data', null);
        $new = $this->send('oi de novo')->json('data.id');

        $this->assertNotSame($old, $new);
        $this->assertSame('encerrada', SupportConversation::find($old)->status);
    }

    public function test_conversation_waiting_for_the_admin_does_not_expire(): void
    {
        $id = $this->send('quero falar com um atendente')->json('data.id');
        SupportConversation::whereKey($id)->update(['last_message_at' => now()->subDays(3)]);

        $this->assertSame($id, $this->send('ainda estou aqui')->json('data.id'));
    }

    public function test_handoff_to_the_admin_and_back_to_the_ai(): void
    {
        $operator = $this->createTenantUser('operador@interlinked.io', 'Joana');

        $id = $this->send('quero falar com um atendente', $operator['token'])
            ->assertJsonPath('data.status', 'humano')
            ->json('data.id');

        // Com o administrador, a IA não responde mais.
        $this->send('é sobre uma avaria', $operator['token'])
            ->assertJsonCount(3, 'data.messages')
            ->assertJsonPath('data.awaiting_reply', false);

        // O administrador vê a conversa, com o nome de quem abriu, e responde.
        $this->getJson('/api/v1/support/conversations?status=humano', $this->authHeaders())
            ->assertJsonPath('data.0.id', $id)
            ->assertJsonPath('data.0.user_name', 'Joana')
            ->assertJsonPath('data.0.last_message.body', 'é sobre uma avaria');
        $this->postJson("/api/v1/support/conversations/{$id}/reply", ['message' => 'Joana, já abri o chamado com a transportadora.'], $this->authHeaders())
            ->assertCreated()
            ->assertJsonPath('data.messages.3.author', 'atendente');

        // A resposta aparece no chat da Joana.
        $this->getJson('/api/v1/support/chat', $this->authHeaders($operator['token']))
            ->assertJsonPath('data.messages.3.body', 'Joana, já abri o chamado com a transportadora.');

        // Devolvida para a IA, volta a responder.
        $this->patchJson("/api/v1/support/conversations/{$id}", ['status' => 'ia'], $this->authHeaders())->assertOk();
        $this->send('NF 000001', $operator['token'])->assertJsonCount(6, 'data.messages');
    }

    public function test_regular_user_sees_only_own_conversations_and_does_not_manage_them(): void
    {
        $operator = $this->createTenantUser('operador@interlinked.io');
        $colleague = $this->createTenantUser('colega@interlinked.io');
        $mine = $this->send('oi', $operator['token'])->json('data.id');
        $theirs = $this->send('oi', $colleague['token'])->json('data.id');

        $this->getJson('/api/v1/support/conversations', $this->authHeaders($operator['token']))
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $mine);
        $this->getJson("/api/v1/support/conversations/{$theirs}", $this->authHeaders($operator['token']))->assertNotFound();

        // Responder como atendente e mudar status é do administrador.
        $this->postJson("/api/v1/support/conversations/{$mine}/reply", ['message' => 'x'], $this->authHeaders($operator['token']))->assertForbidden();
        $this->patchJson("/api/v1/support/conversations/{$mine}", ['status' => 'humano'], $this->authHeaders($operator['token']))->assertForbidden();

        // O administrador vê as duas.
        $this->getJson('/api/v1/support/conversations', $this->authHeaders())->assertJsonCount(2, 'data');
    }

    public function test_closed_conversation_is_not_reopened(): void
    {
        $id = $this->send('oi')->json('data.id');
        $this->patchJson("/api/v1/support/conversations/{$id}", ['status' => 'encerrada'], $this->authHeaders())->assertOk();

        $this->postJson("/api/v1/support/conversations/{$id}/reply", ['message' => 'oi'], $this->authHeaders())->assertStatus(422);
        // Reabrir criaria uma segunda conversa aberta para o mesmo usuário.
        $this->patchJson("/api/v1/support/conversations/{$id}", ['status' => 'ia'], $this->authHeaders())->assertStatus(422);
        $this->assertNotSame($id, $this->send('oi de novo')->json('data.id'));
    }

    public function test_conversations_are_isolated_by_tenant(): void
    {
        $id = $this->send('oi')->json('data.id');
        $tenantB = $this->createTenant('b@interlinked.io');

        $this->getJson("/api/v1/support/conversations/{$id}", $this->authHeaders($tenantB['token']))->assertNotFound();
        $this->postJson("/api/v1/support/conversations/{$id}/reply", ['message' => 'x'], $this->authHeaders($tenantB['token']))->assertNotFound();
        $this->patchJson("/api/v1/support/conversations/{$id}", ['status' => 'encerrada'], $this->authHeaders($tenantB['token']))->assertNotFound();
        $this->getJson('/api/v1/support/conversations', $this->authHeaders($tenantB['token']))->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/support/chat', $this->authHeaders($tenantB['token']))->assertJsonPath('data', null);

        // E o assistente do tenant B não enxerga as entregas do A.
        $this->assertStringContainsString('Nenhuma entrega', $this->send('NF 000001', $tenantB['token'])->json('data.messages.1.body'));
        $this->assertSame('ia', SupportConversation::withoutGlobalScopes()->find($id)->status);
    }

    public function test_message_is_validated(): void
    {
        $this->send('')->assertStatus(422);
        $this->send('   ')->assertStatus(422);
        $this->send(str_repeat('a', 2001))->assertStatus(422);
        $this->postJson('/api/v1/support/chat', ['message' => ['array']], $this->authHeaders())->assertStatus(422);
        $this->getJson('/api/v1/support/conversations?status=qualquer', $this->authHeaders())->assertStatus(422);
        $this->assertSame(0, SupportConversation::count());
    }

    public function test_chat_is_rate_limited_per_user(): void
    {
        Queue::fake();
        for ($i = 0; $i < 12; $i++) {
            $this->send("mensagem {$i}")->assertCreated();
        }
        $this->send('mais uma')->assertStatus(429);

        // O limite é por usuário: outra pessoa da empresa continua usando.
        $operator = $this->createTenantUser('operador@interlinked.io');
        $this->send('oi', $operator['token'])->assertCreated();
    }

    public function test_api_limit_is_per_session_not_per_shared_ip(): void
    {
        // A tela do chat consulta a resposta enquanto a IA pensa. Com o limite
        // por IP, quem está no mesmo escritório dividiria as 60 por minuto.
        for ($i = 0; $i < 60; $i++) {
            $this->getJson('/api/v1/support/chat', $this->authHeaders())->assertOk();
        }
        $this->getJson('/api/v1/support/chat', $this->authHeaders())->assertStatus(429);

        $operator = $this->createTenantUser('operador@interlinked.io');
        $this->getJson('/api/v1/support/chat', $this->authHeaders($operator['token']))->assertOk();
    }

    public function test_message_waits_for_the_ai_in_the_queue(): void
    {
        Queue::fake();

        $this->send('oi')
            ->assertCreated()
            ->assertJsonPath('data.awaiting_reply', true)
            ->assertJsonCount(1, 'data.messages');

        Queue::assertPushed(AnswerChatMessageJob::class, fn ($job) => $job->companyId === $this->adminCompanyId
            && SupportMessage::find($job->messageId)->body === 'oi');
    }

    public function test_two_messages_in_a_row_keep_typing_until_the_last_answer(): void
    {
        Queue::fake();
        $id = $this->send('oi')->json('data.id');
        $this->send('NF 000001');

        $jobs = Queue::pushed(AnswerChatMessageJob::class)->values();
        $this->assertCount(2, $jobs);

        // A primeira resposta não pode desligar o "digitando...": a tela
        // pararia de consultar e a segunda resposta só apareceria recarregando.
        app()->call([$jobs[0], 'handle']);
        $this->assertTrue(SupportConversation::find($id)->awaiting_reply);

        app()->call([$jobs[1], 'handle']);
        $conversation = SupportConversation::find($id);
        $this->assertFalse($conversation->awaiting_reply);
        $this->assertSame(['usuario', 'usuario', 'assistente', 'assistente'], $conversation->messages()->orderBy('created_at')->orderBy('id')->pluck('author')->all());
    }

    public function test_job_ignores_a_message_of_another_conversation(): void
    {
        $operator = $this->createTenantUser('operador@interlinked.io');
        Queue::fake();
        $mine = $this->send('oi')->json('data.id');
        $theirs = $this->send('NF 000001', $operator['token'])->json('data.id');

        app()->call([new AnswerChatMessageJob($this->adminCompanyId, $mine, $this->lastUserMessageId($theirs)), 'handle']);

        $this->assertSame(0, SupportMessage::where('author', 'assistente')->count());
    }

    public function test_failed_answer_job_tells_the_user_and_hands_off(): void
    {
        Queue::fake();
        $id = $this->send('oi')->json('data.id');

        (new AnswerChatMessageJob($this->adminCompanyId, $id, $this->lastUserMessageId($id)))->failed(new \RuntimeException('worker morto'));

        $conversation = SupportConversation::find($id);
        $this->assertFalse($conversation->awaiting_reply);
        $this->assertSame('humano', $conversation->status);
        $this->assertStringContainsString('administrador', SupportMessage::where('author', 'assistente')->value('body'));
    }

    public function test_answer_waits_while_conversation_is_busy(): void
    {
        Queue::fake();
        $id = $this->send('NF 000001')->json('data.id');

        $lock = Cache::lock("support_conversation:{$id}", 60);
        $lock->get();

        // Na fila de verdade: volta para a fila em vez de responder por cima.
        $queued = Mockery::mock(QueueJob::class);
        $queued->shouldReceive('getConnectionName')->andReturn('database');
        $queued->shouldReceive('release')->once()->with(15);
        $job = new AnswerChatMessageJob($this->adminCompanyId, $id, $this->lastUserMessageId($id));
        $job->lockWait = 0;
        $job->setJob($queued);
        app()->call([$job, 'handle']);
        $this->assertSame(0, SupportMessage::where('author', 'assistente')->count());
        $this->assertTrue(SupportConversation::find($id)->awaiting_reply);

        $lock->release();
        app()->call([$job, 'handle']);
        $this->assertStringContainsString('NF 000001', SupportMessage::where('author', 'assistente')->value('body'));
        $this->assertFalse(SupportConversation::find($id)->awaiting_reply);
    }

    public function test_busy_conversation_on_sync_queue_asks_to_resend(): void
    {
        Queue::fake();
        $id = $this->send('oi')->json('data.id');
        $lock = Cache::lock("support_conversation:{$id}", 60);
        $lock->get();

        $job = new AnswerChatMessageJob($this->adminCompanyId, $id, $this->lastUserMessageId($id));
        $job->lockWait = 0;
        app()->call([$job, 'handle']);

        // Sem worker não há "depois": avisa para mandar de novo, e a conversa
        // continua com a IA (antes ia para o administrador e a resposta que
        // estava sendo gerada era descartada).
        $conversation = SupportConversation::find($id);
        $this->assertFalse($conversation->awaiting_reply);
        $this->assertSame('ia', $conversation->status);
        $this->assertStringContainsString('Mande esta mensagem de novo', SupportMessage::where('author', 'assistente')->value('body'));
        $lock->release();
    }

    public function test_answers_finishing_out_of_order_do_not_leave_typing_forever(): void
    {
        Queue::fake();
        $id = $this->send('oi')->json('data.id');
        $this->send('NF 000001');
        $jobs = Queue::pushed(AnswerChatMessageJob::class)->values();

        // A segunda termina antes da primeira (dois workers, ou worker reiniciado).
        app()->call([$jobs[1], 'handle']);
        $this->assertTrue(SupportConversation::find($id)->awaiting_reply);
        app()->call([$jobs[0], 'handle']);

        $this->assertFalse(SupportConversation::find($id)->awaiting_reply);
        $this->assertSame(2, SupportMessage::where('author', 'assistente')->count());
    }

    public function test_repeated_job_does_not_answer_twice(): void
    {
        Queue::fake();
        $id = $this->send('NF 000001')->json('data.id');
        $job = Queue::pushed(AnswerChatMessageJob::class)->first();

        // Worker morto depois de responder: a fila entrega o mesmo job de novo.
        app()->call([$job, 'handle']);
        app()->call([$job, 'handle']);

        $this->assertSame(1, SupportMessage::where('conversation_id', $id)->where('author', 'assistente')->count());
    }

    public function test_ai_reply_is_dropped_when_the_admin_took_over_meanwhile(): void
    {
        $this->app->bind(SupportAssistant::class, fn () => new class implements SupportAssistant
        {
            public function answer(ConversationEntity $conversation, string $message): SupportReply
            {
                // Enquanto a IA "pensava", o administrador assumiu.
                SupportConversation::whereKey($conversation->id)->update(['status' => 'humano']);

                return new SupportReply('resposta atrasada da IA');
            }
        });

        $id = $this->send('oi')->json('data.id');

        $this->assertSame(0, SupportMessage::where('body', 'resposta atrasada da IA')->count());
        $this->assertFalse(SupportConversation::find($id)->awaiting_reply);
    }

    public function test_reply_that_created_something_arrives_even_after_takeover(): void
    {
        $this->app->bind(SupportAssistant::class, fn () => new class implements SupportAssistant
        {
            public function answer(ConversationEntity $conversation, string $message): SupportReply
            {
                // O frete foi contratado e, antes da resposta sair, o admin assumiu.
                SupportConversation::whereKey($conversation->id)->update(['status' => 'humano']);

                return new SupportReply('Contratado! Solicitação SC-20261201-0001.', acted: true);
            }
        });

        $this->send('sim, confirmo');

        // Descartar faria ninguém saber do contrato (e alguém contrataria de novo).
        $this->assertSame(1, SupportMessage::where('body', 'Contratado! Solicitação SC-20261201-0001.')->count());
    }

    public function test_dropped_reply_does_not_enter_the_transcript(): void
    {
        $this->app->bind(SupportAssistant::class, fn () => new class implements SupportAssistant
        {
            public function answer(ConversationEntity $conversation, string $message): SupportReply
            {
                SupportConversation::whereKey($conversation->id)->update(['status' => 'humano']);

                return new SupportReply('Confirma a opção 1?', transcript: [
                    ['role' => 'user', 'content' => 'pode contratar'],
                    ['role' => 'assistant', 'content' => 'Confirma a opção 1?'],
                ]);
            }
        });

        $id = $this->send('pode contratar')->json('data.id');

        // A pergunta que ninguém viu não pode virar contexto para um "sim" depois.
        $this->assertSame(['user'], SupportAiTurn::where('conversation_id', $id)->pluck('role')->all());
    }

    public function test_messages_exchanged_with_the_admin_enter_the_transcript(): void
    {
        $id = $this->send('quero falar com um atendente')->json('data.id');
        $this->send('a caixa chegou amassada');
        $this->postJson("/api/v1/support/conversations/{$id}/reply", ['message' => 'Vou acionar o seguro.'], $this->authHeaders())->assertCreated();

        $contents = json_encode(SupportAiTurn::where('conversation_id', $id)->orderBy('id')->pluck('content')->all(), JSON_UNESCAPED_UNICODE);
        $this->assertStringContainsString('a caixa chegou amassada', $contents);
        $this->assertStringContainsString('Vou acionar o seguro.', $contents);
    }

    public function test_reply_to_a_closed_conversation_inserts_nothing(): void
    {
        $id = $this->send('oi')->json('data.id');
        $this->postJson('/api/v1/support/chat/new', [], $this->authHeaders());

        $this->postJson("/api/v1/support/conversations/{$id}/reply", ['message' => 'tarde demais'], $this->authHeaders())->assertStatus(422);
        $this->assertSame(0, SupportMessage::where('body', 'tarde demais')->count());
    }

    public function test_rules_read_weight_in_brazilian_format(): void
    {
        $reply = $this->send('cotar 17500-000 para 86020-000, 1.200 kg, R$ 2.500,00')->json('data.messages.1.body');

        // "1.200 kg" virava 1,2 kg. A resposta mostra o peso e o valor usados.
        $this->assertStringContainsString('1.200,00 kg', $reply);
        $quotation = Quotation::where('nf_number', 'like', 'CHAT-%')->firstOrFail();
        $this->assertEquals(1200, (float) $quotation->weight);
        $this->assertEquals(2500, (float) $quotation->cargo_value);
    }

    public function test_assistant_crash_hands_off_with_a_message(): void
    {
        $this->app->bind(SupportAssistant::class, fn () => new class implements SupportAssistant
        {
            public function answer(ConversationEntity $conversation, string $message): SupportReply
            {
                throw new \RuntimeException('falha inesperada');
            }
        });

        $response = $this->send('oi')->assertCreated();

        $response->assertJsonPath('data.status', 'humano')
            ->assertJsonPath('data.awaiting_reply', false);
        $this->assertStringContainsString('administrador', $response->json('data.messages.1.body'));
    }

    public function test_tools_recheck_the_user_when_the_answer_runs(): void
    {
        $this->createTenantUser('operador@interlinked.io');
        $operatorId = User::where('email', 'operador@interlinked.io')->value('id');
        $conversation = new ConversationEntity(id: null, companyId: $this->adminCompanyId, userId: $operatorId);
        $toolbox = app(SupportToolbox::class);

        $this->assertArrayHasKey('total', $toolbox->run($conversation, 'listar_contratacoes', ['status' => 'todas']));

        // Inativado depois de mandar a mensagem: a resposta na fila não usa
        // mais os dados da empresa.
        User::whereKey($operatorId)->update(['status' => 'Inativo']);
        $this->expectException(\DomainException::class);
        $toolbox->run($conversation, 'listar_contratacoes', ['status' => 'todas']);
    }

    public function test_ai_contract_tool_refuses_an_expired_quote_before_asking_to_confirm(): void
    {
        $quotation = $this->createQuotation();
        Quotation::whereKey($quotation['id'])->update(['valid_until' => now('America/Sao_Paulo')->subDay()->toDateString()]);
        $conversationId = $this->send('oi')->json('data.id');
        $conversation = new ConversationEntity(id: $conversationId, companyId: $this->adminCompanyId, userId: User::where('email', 'admin@interlinked.io')->value('id'));

        try {
            app(SupportToolbox::class)->run($conversation, 'contratar_frete', [
                'cotacao_id' => $quotation['id'],
                'transportadora_id' => $quotation['results'][0]['carrier_id'],
                'usuario_confirmou' => true,
            ]);
            $this->fail('Contratou cotação expirada');
        } catch (\DomainException $e) {
            $this->assertStringContainsString('não está mais válida', $e->getMessage());
        }
        // Nem chegou a guardar a confirmação pendente.
        $this->assertNull(Cache::get("support_pending_contract:{$conversationId}"));
    }

    public function test_tools_refuse_a_user_from_another_company(): void
    {
        $tenantB = $this->createTenant('b@interlinked.io');
        $userB = User::withoutGlobalScopes()->where('email', 'b@interlinked.io')->value('id');

        // Conversa forjada com a empresa A e um usuário da empresa B.
        $this->expectException(\DomainException::class);
        app(SupportToolbox::class)->run(
            new ConversationEntity(id: null, companyId: $this->adminCompanyId, userId: $userB),
            'listar_contratacoes',
            ['status' => 'todas'],
        );
    }

    public function test_deleted_user_keeps_conversation_history(): void
    {
        $operator = $this->createTenantUser('operador@interlinked.io');
        $id = $this->send('oi', $operator['token'])->json('data.id');

        $this->deleteJson('/api/v1/users/'.User::where('email', 'operador@interlinked.io')->value('id'), [], $this->authHeaders())->assertOk();

        $this->getJson("/api/v1/support/conversations/{$id}", $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.user_id', null)
            ->assertJsonCount(2, 'data.messages');
    }
}
