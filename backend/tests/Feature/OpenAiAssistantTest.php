<?php

namespace Tests\Feature;

use App\Domain\Repositories\SupportConversationRepository;
use App\Models\Contract;
use App\Models\Quotation;
use App\Models\SupportAiTurn;
use App\Models\SupportConversation;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;

/**
 * Chat respondido por IA no formato da OpenAI (OpenRouter, Google AI Studio),
 * com o provedor simulado. Prova o loop de ferramentas, o que é reenviado ao
 * provedor e o comportamento quando ele falha.
 */
class OpenAiAssistantTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Sleep::fake();
        config([
            'services.llm.provider' => 'openrouter',
            'services.llm.api_key' => 'sk-or-v1-teste',
            'services.llm.model' => null,
            'services.llm.base_url' => null,
            'services.llm.timeout' => 30,
        ]);
    }

    private function send(string $message, ?string $token = null)
    {
        return $this->postJson('/api/v1/support/chat', ['message' => $message], $this->authHeaders($token))->assertCreated();
    }

    private static function text(string $content): array
    {
        return ['choices' => [['message' => ['role' => 'assistant', 'content' => $content], 'finish_reason' => 'stop']]];
    }

    private static function toolCall(string $name, array|string $arguments, string $id = 'call_1', array $extra = []): array
    {
        return ['choices' => [['message' => [
            'role' => 'assistant',
            'content' => null,
            'tool_calls' => [array_merge([
                'id' => $id,
                'type' => 'function',
                'function' => ['name' => $name, 'arguments' => is_string($arguments) ? $arguments : json_encode($arguments)],
            ], $extra)],
        ], 'finish_reason' => 'tool_calls']]];
    }

    /** @return Request[] */
    private function providerRequests(): array
    {
        return array_map(fn ($pair) => $pair[0], Http::recorded(fn (Request $r) => str_contains($r->url(), '/chat/completions'))->all());
    }

    /** Toda chamada de ferramenta tem resposta logo depois, e nada responde a chamada inexistente. */
    private function assertValidTranscript(string $conversationId): void
    {
        $turns = SupportAiTurn::where('conversation_id', $conversationId)->orderBy('id')->pluck('content')->all();
        $pending = [];
        foreach ($turns as $turn) {
            if ($turn['role'] === 'tool') {
                $this->assertArrayHasKey($turn['tool_call_id'], $pending, 'resposta de ferramenta sem chamada');
                unset($pending[$turn['tool_call_id']]);

                continue;
            }
            $this->assertSame([], $pending, 'chamada de ferramenta sem resposta');
            foreach ($turn['tool_calls'] ?? [] as $call) {
                $this->assertNotSame('', $call['id']);
                $pending[$call['id']] = true;
            }
        }
        $this->assertSame([], $pending);
        $this->assertSame('assistant', end($turns)['role']);
    }

    public function test_simple_answer_goes_through_openrouter(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response(self::text('Olá! Como posso ajudar?'))]);

        $response = $this->send('oi');

        $response->assertJsonPath('data.messages.1.body', 'Olá! Como posso ajudar?')
            ->assertJsonPath('data.status', 'ia');
        Http::assertSent(function (Request $r) {
            return $r->url() === 'https://openrouter.ai/api/v1/chat/completions'
                && $r->hasHeader('Authorization', 'Bearer sk-or-v1-teste')
                && $r->hasHeader('X-Title', 'InterlinkedLog')
                && $r['model'] === 'openrouter/free'
                && $r['messages'][0]['role'] === 'system'
                && str_contains($r['messages'][1]['content'], 'empresa: ')
                && str_contains($r['messages'][1]['content'], "\noi")
                && count($r['tools']) === 5
                && $r['tools'][0]['type'] === 'function';
        });
    }

    public function test_tool_loop_answers_with_company_data(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('consultar_entrega', ['referencia' => '000001']))
            ->push(self::text('A NF 000001 está a caminho de Londrina.')),
        ]);

        $id = $this->send('onde está a nota 1?')
            ->assertJsonPath('data.messages.1.body', 'A NF 000001 está a caminho de Londrina.')
            ->json('data.id');

        // A segunda chamada leva a chamada da ferramenta e o resultado real.
        $second = $this->providerRequests()[1];
        $messages = $second['messages'];
        $this->assertSame('assistant', $messages[2]['role']);
        $this->assertSame('call_1', $messages[2]['tool_calls'][0]['id']);
        $this->assertSame('tool', $messages[3]['role']);
        $this->assertSame('call_1', $messages[3]['tool_call_id']);
        $result = json_decode($messages[3]['content'], true);
        $this->assertTrue($result['encontrado']);
        $this->assertSame('Londrina/PR', $result['entregas'][0]['destino']);

        $this->assertSame(['user', 'assistant', 'tool', 'assistant'], SupportAiTurn::where('conversation_id', $id)->orderBy('id')->pluck('role')->all());
        $this->assertValidTranscript($id);
    }

    public function test_next_message_resends_the_whole_exchange(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('listar_contratacoes', ['status' => 'todas']))
            ->push(self::text('Você tem contratações.'))
            ->push(self::text('De nada!')),
        ]);

        $this->send('o que eu contratei?');
        $this->send('obrigado');

        $third = $this->providerRequests()[2]['messages'];
        $this->assertSame(['system', 'user', 'assistant', 'tool', 'assistant', 'user'], array_column($third, 'role'));
        // Só a primeira mensagem leva o contexto da empresa.
        $this->assertStringNotContainsString('empresa:', $third[5]['content']);
        $this->assertStringContainsString('obrigado', $third[5]['content']);
    }

    public function test_long_conversation_sends_only_the_recent_part(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response(self::text('ok'))]);
        $id = $this->send('primeira')->json('data.id');
        // 60 trocas antigas com ferramenta: user, assistant(tool_calls), tool, assistant.
        $old = [];
        for ($i = 0; $i < 15; $i++) {
            $old[] = ['role' => 'user', 'content' => "pergunta {$i}"];
            $old[] = ['role' => 'assistant', 'content' => null, 'tool_calls' => [['id' => "old_{$i}", 'type' => 'function', 'function' => ['name' => 'listar_contratacoes', 'arguments' => '{}']]]];
            $old[] = ['role' => 'tool', 'tool_call_id' => "old_{$i}", 'content' => '{}'];
            $old[] = ['role' => 'assistant', 'content' => "resposta {$i}"];
        }
        app(SupportConversationRepository::class)->appendTranscript($id, $old);

        $this->send('última');

        $requests = $this->providerRequests();
        $messages = end($requests)['messages'];
        $history = array_slice($messages, 1, -1);
        $this->assertLessThanOrEqual(40, count($history));
        // Começa numa mensagem do usuário: nenhuma resposta de ferramenta órfã.
        $this->assertSame('user', $history[0]['role']);
        $this->assertStringContainsString('última', end($messages)['content']);
        // A transcrição guardada continua inteira.
        $this->assertGreaterThan(60, SupportAiTurn::where('conversation_id', $id)->count());
    }

    public function test_gemini_format_with_empty_ids_and_thought_signatures(): void
    {
        config([
            'services.llm.provider' => 'gemini',
            'services.llm.api_key' => 'AIza-teste',
        ]);
        $signature = ['google' => ['thought_signature' => 'assinatura-opaca']];
        Http::fake(['generativelanguage.googleapis.com/*' => Http::sequence()
            ->push(self::toolCall('consultar_entrega', ['referencia' => '000001'], id: '', extra: ['extra_content' => $signature]))
            ->push(self::text('Encontrei a NF 000001.')),
        ]);

        $id = $this->send('nota 000001')->assertJsonPath('data.messages.1.body', 'Encontrei a NF 000001.')->json('data.id');

        $requests = $this->providerRequests();
        $this->assertSame('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', $requests[0]->url());
        $this->assertSame('gemini-flash-latest', $requests[0]['model']);
        $this->assertFalse($requests[0]->hasHeader('X-Title'));

        // Id gerado (o Gemini pode mandar vazio) e a assinatura devolvida intacta.
        $call = $requests[1]['messages'][2]['tool_calls'][0];
        $this->assertNotSame('', $call['id']);
        $this->assertSame($signature, $call['extra_content']);
        $this->assertSame($call['id'], $requests[1]['messages'][3]['tool_call_id']);
        $this->assertValidTranscript($id);
    }

    public function test_provider_specific_parameters(): void
    {
        Http::fake([
            'openrouter.ai/*' => Http::response(self::text('ok')),
            'generativelanguage.googleapis.com/*' => Http::response(self::text('ok')),
        ]);

        $this->send('oi');
        $openrouter = $this->providerRequests()[0];
        $this->assertSame(0.2, $openrouter['temperature']);
        $this->assertArrayNotHasKey('reasoning_effort', $openrouter->data());

        // Gemini 3: o Google recomenda a temperatura padrão; raciocínio baixo.
        config(['services.llm.provider' => 'gemini', 'services.llm.api_key' => 'AIza-teste']);
        $this->send('oi de novo');
        $gemini = $this->providerRequests()[1];
        $this->assertArrayNotHasKey('temperature', $gemini->data());
        $this->assertSame('low', $gemini['reasoning_effort']);
    }

    public function test_switching_provider_mid_conversation_drops_foreign_fields(): void
    {
        $signature = ['google' => ['thought_signature' => 'assinatura-gemini']];
        Http::fake([
            'generativelanguage.googleapis.com/*' => Http::sequence()
                ->push(self::toolCall('listar_contratacoes', ['status' => 'todas'], id: 'call_g', extra: ['extra_content' => $signature]))
                ->push(['choices' => [['message' => ['role' => 'assistant', 'content' => 'Lista.', 'reasoning_details' => [['type' => 'x']]], 'finish_reason' => 'stop']]]),
            'openrouter.ai/*' => Http::response(self::text('ok')),
        ]);
        config(['services.llm.provider' => 'gemini', 'services.llm.api_key' => 'AIza-teste']);
        $this->send('o que contratei?');

        // A cota do Gemini acabou e o admin trocou para o OpenRouter.
        config(['services.llm.provider' => 'openrouter', 'services.llm.api_key' => 'sk-or-v1-teste']);
        $this->send('obrigado');

        $requests = $this->providerRequests();
        $sent = json_encode(end($requests)['messages']);
        $this->assertStringNotContainsString('extra_content', $sent);
        $this->assertStringContainsString('reasoning_details', $sent);
        // E o Gemini, no segundo pedido da primeira troca, não recebeu campo do OpenRouter.
        $this->assertStringNotContainsString('reasoning_details', json_encode($requests[1]['messages']));
    }

    public function test_custom_provider_uses_the_configured_endpoint(): void
    {
        config([
            'services.llm.provider' => 'custom',
            'services.llm.base_url' => 'https://llm.exemplo.com/v1/',
            'services.llm.model' => 'modelo-x',
        ]);
        Http::fake(['llm.exemplo.com/*' => Http::response(self::text('oi'))]);

        $this->send('oi')->assertJsonPath('data.messages.1.body', 'oi');
        Http::assertSent(fn (Request $r) => $r->url() === 'https://llm.exemplo.com/v1/chat/completions' && $r['model'] === 'modelo-x');
    }

    public function test_provider_down_before_any_tool_falls_back_to_rules(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response(['error' => ['message' => 'Internal error']], 500)]);

        $response = $this->send('nota 000001');

        // As regras respondem com os dados reais, e a conversa segue com a IA.
        $this->assertStringContainsString('NF 000001', $response->json('data.messages.1.body'));
        $response->assertJsonPath('data.status', 'ia');
        $this->assertValidTranscript($response->json('data.id'));
    }

    public function test_free_tier_rate_limit_is_retried(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(['error' => ['message' => 'Rate limit exceeded: free-models-per-min']], 429)
            ->push(self::text('Respondido na segunda tentativa.')),
        ]);

        $this->send('oi')->assertJsonPath('data.messages.1.body', 'Respondido na segunda tentativa.');
        Sleep::assertSleptTimes(1);
    }

    public function test_provider_down_after_a_tool_ran_hands_off(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('listar_contratacoes', ['status' => 'todas']))
            ->push(['error' => ['message' => 'Upstream error']], 500),
        ]);

        $response = $this->send('o que eu contratei?');

        // As regras não sabem o que a ferramenta já fez: o administrador confere.
        $response->assertJsonPath('data.status', 'humano');
        $this->assertStringContainsString('administrador', $response->json('data.messages.1.body'));
        $this->assertValidTranscript($response->json('data.id'));
    }

    public function test_truncated_answer_does_not_run_the_requested_tools(): void
    {
        $truncated = self::toolCall('contratar_frete', ['cotacao_id' => 'x', 'transportadora_id' => 'y', 'usuario_confirmou' => true]);
        $truncated['choices'][0]['finish_reason'] = 'length';
        Http::fake(['openrouter.ai/*' => Http::response($truncated)]);
        $before = Contract::count();

        $id = $this->send('contrata aí')->json('data.id');

        $this->assertSame($before, Contract::count());
        $this->assertValidTranscript($id);
        $this->assertStringContainsString('Não executada', SupportAiTurn::where('conversation_id', $id)->where('role', 'tool')->first()->content['content']);
    }

    public function test_bad_tool_arguments_and_unknown_tools_return_errors_to_the_model(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('consultar_entrega', '{referencia: 0001', id: 'call_a'))
            ->push(self::toolCall('apagar_banco', [], id: 'call_b'))
            ->push(self::text('Não consegui consultar.')),
        ]);

        $id = $this->send('nota 1')->assertJsonPath('data.messages.1.body', 'Não consegui consultar.')->json('data.id');

        $results = SupportAiTurn::where('conversation_id', $id)->where('role', 'tool')->orderBy('id')->get()
            ->map(fn ($t) => json_decode($t->content['content'], true)['erro'] ?? null)->all();
        $this->assertStringContainsString('Argumentos inválidos', $results[0]);
        $this->assertStringContainsString('Ferramenta desconhecida', $results[1]);
    }

    private function quoteCall(array $overrides = [], string $id = 'call_q'): array
    {
        return self::toolCall('cotar_frete', array_merge([
            'cep_origem' => '17500000', 'cep_destino' => '86020000', 'peso_kg' => 30,
            'valor_mercadoria' => 2500, 'volumes' => 1, 'numero_nf' => '',
        ], $overrides), id: $id);
    }

    private function contractCall(Request $r, bool $confirmed, string $id): array
    {
        return self::toolCall('contratar_frete', [
            'cotacao_id' => $this->quoteResult($r)['cotacao_id'],
            'transportadora_id' => $this->quoteResult($r)['opcoes'][0]['transportadora_id'],
            'usuario_confirmou' => $confirmed,
        ], id: $id);
    }

    public function test_quote_then_contract_only_after_the_user_answers_the_confirmation(): void
    {
        $step = 0;
        Http::fake(['openrouter.ai/*' => function (Request $r) use (&$step) {
            return Http::response(match (++$step) {
                1 => $this->quoteCall(),
                2 => self::text('Opções: 1. ...'),
                // Mensagem 2 ("pode contratar a mais barata"): sem confirmação, recusa.
                3 => $this->contractCall($r, false, 'call_2'),
                // Insiste na mesma rodada, agora dizendo que confirmou: o
                // servidor só registra a proposta e pede a confirmação.
                4 => $this->contractCall($r, true, 'call_3'),
                5 => self::text('Confirma a Braspress por R$ X?'),
                // Mensagem 3 ("sim"): a resposta à pergunta — contrata.
                6 => $this->contractCall($r, true, 'call_4'),
                default => self::text('Contratado!'),
            });
        }]);
        $before = Contract::count();

        $this->send('cotar de 17500-000 para 86020-000, 30 kg, R$ 2.500');
        $this->send('pode contratar a mais barata');
        $this->assertSame($before, Contract::count());
        $pending = SupportAiTurn::where('role', 'tool')->orderByDesc('id')->first()->content['content'];
        $this->assertStringContainsString('Confirmação pendente', $pending);

        $id = $this->send('sim')->assertJsonPath('data.messages.5.body', 'Contratado!')->json('data.id');
        $this->assertSame($before + 1, Contract::count());
        $this->assertValidTranscript($id);
    }

    public function test_contract_is_refused_unless_it_is_the_immediate_answer(): void
    {
        $step = 0;
        Http::fake(['openrouter.ai/*' => function (Request $r) use (&$step) {
            return Http::response(match (++$step) {
                1 => $this->quoteCall(),
                2 => $this->contractCall($r, true, 'call_1'),
                3 => self::text('Confirma a opção 1?'),
                4 => self::text('Tudo bem, não contrato.'),
                // Duas mensagens depois ("não" e "e o prazo?"), o modelo tenta
                // contratar a mesma opção: o "não" ficou no meio.
                5 => $this->contractCall($r, true, 'call_2'),
                default => self::text('Ok.'),
            });
        }]);
        $before = Contract::count();

        $this->send('cotar e já contrata a mais barata: 17500-000 para 86020-000, 30 kg, R$ 2.500');
        $this->send('não');
        $this->send('e o prazo?');

        $this->assertSame($before, Contract::count());
    }

    public function test_rules_quote_is_forgotten_once_the_ai_answers(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(['error' => ['message' => 'Rate limit']], 500)
            ->push(self::text('Para outra cotação, me passe os dados.'))
            ->push(['error' => ['message' => 'Rate limit']], 500),
        ]);
        $before = Contract::count();

        // 1) provedor fora: as regras cotam e guardam as opções;
        $this->send('cotar 17500-000 para 86020-000, 30 kg, R$ 2.500,00');
        // 2) a IA volta e responde outra coisa (poderia ter cotado outra carga);
        $this->send('na verdade quero cotar outra carga');
        // 3) provedor fora de novo: "contratar 1" não contrata a cotação antiga.
        $reply = $this->send('contratar 1')->json('data.messages.5.body');

        $this->assertStringContainsString('Não encontrei essa opção', $reply);
        $this->assertSame($before, Contract::count());
    }

    public function test_brazilian_number_strings_are_refused_and_used_values_echoed(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push($this->quoteCall(['peso_kg' => '1.200', 'valor_mercadoria' => '2.500,00']))
            ->push($this->quoteCall(['peso_kg' => '30', 'valor_mercadoria' => '2500.50', 'cep_origem' => '17500-000 (Marília)'], 'call_b'))
            ->push(self::text('ok')),
        ]);
        $before = Quotation::count();

        $id = $this->send('cotar')->json('data.id');

        $results = SupportAiTurn::where('conversation_id', $id)->where('role', 'tool')->orderBy('id')->get()
            ->map(fn ($t) => json_decode($t->content['content'], true))->all();
        // "2.500,00" virava R$ 2,50 com (float): agora é recusado com a explicação.
        $this->assertStringContainsString('sem separador de milhar', $results[0]['erro']);
        // Texto sem ambiguidade é aceito, o CEP com texto junto é normalizado,
        // e o resultado devolve os valores usados.
        $this->assertSame(30, (int) $results[1]['peso_kg']);
        $this->assertSame(2500.5, (float) $results[1]['valor_mercadoria']);
        $this->assertSame($before + 1, Quotation::count());
        $this->assertSame('17500000', Quotation::where('nf_number', 'like', 'CHAT-%')->value('origin_cep'));
    }

    public function test_company_ai_budget_falls_back_to_rules(): void
    {
        config(['services.llm.company_calls_per_hour' => 1]);
        Http::fake(['openrouter.ai/*' => Http::response(self::text('Olá pela IA'))]);

        $this->send('oi')->assertJsonPath('data.messages.1.body', 'Olá pela IA');
        $reply = $this->send('nota 000001')->json('data.messages.3.body');

        // Acima do teto da empresa, sem chamar o provedor: responde por regras.
        $this->assertCount(1, $this->providerRequests());
        $this->assertStringContainsString('NF 000001', $reply);
    }

    public function test_consecutive_messages_of_the_same_role_are_joined(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response(self::text('ok'))]);
        $id = $this->send('primeira')->json('data.id');
        // Mensagem mandada ao administrador, resposta dele e outra mensagem.
        app(SupportConversationRepository::class)->appendTranscript($id, [
            ['role' => 'user', 'content' => '(mensagem enviada ao administrador)\nchegou amassado'],
            ['role' => 'user', 'content' => '(mensagem enviada ao administrador)\nalguém aí?'],
        ]);

        $this->send('e agora?');

        $requests = $this->providerRequests();
        $roles = array_column(end($requests)['messages'], 'role');
        for ($i = 1; $i < count($roles); $i++) {
            $this->assertFalse($roles[$i] === $roles[$i - 1] && $roles[$i] !== 'tool', 'papéis repetidos: '.implode(',', $roles));
        }
        $this->assertStringContainsString('alguém aí?', json_encode(end($requests)['messages'], JSON_UNESCAPED_UNICODE));
    }

    public function test_history_is_capped_by_size(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response(self::text('ok'))]);
        $id = $this->send('primeira')->json('data.id');
        $big = str_repeat('x', 5000);
        $old = [];
        for ($i = 0; $i < 10; $i++) {
            $old[] = ['role' => 'user', 'content' => "pergunta {$i}"];
            $old[] = ['role' => 'assistant', 'content' => null, 'tool_calls' => [['id' => "big_{$i}", 'type' => 'function', 'function' => ['name' => 'listar_contratacoes', 'arguments' => '{}']]]];
            $old[] = ['role' => 'tool', 'tool_call_id' => "big_{$i}", 'content' => $big];
            $old[] = ['role' => 'assistant', 'content' => "resposta {$i}"];
        }
        app(SupportConversationRepository::class)->appendTranscript($id, $old);

        $this->send('última');

        $requests = $this->providerRequests();
        $history = array_slice(end($requests)['messages'], 1, -1);
        $this->assertLessThanOrEqual(24000, strlen(json_encode($history)));
        $this->assertSame('user', $history[0]['role']);
        $this->assertStringContainsString('resposta 9', json_encode($history));
    }

    public function test_contract_tool_refuses_a_quotation_of_another_company(): void
    {
        $foreign = $this->createQuotation()['id'];
        $tenantB = $this->createTenant('b@interlinked.io');
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('contratar_frete', ['cotacao_id' => $foreign, 'transportadora_id' => 'x', 'usuario_confirmou' => true]))
            ->push(self::text('Não encontrei.')),
        ]);
        $before = Contract::withoutGlobalScopes()->count();

        $id = $this->send('contrata a cotação '.$foreign, $tenantB['token'])->json('data.id');

        $this->assertSame($before, Contract::withoutGlobalScopes()->count());
        $result = SupportAiTurn::where('conversation_id', $id)->where('role', 'tool')->first()->content['content'];
        $this->assertStringContainsString('Cotação não encontrada', $result);
    }

    public function test_made_up_ids_and_out_of_range_values_return_clear_errors(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('contratar_frete', ['cotacao_id' => '1', 'transportadora_id' => 'a mais barata', 'usuario_confirmou' => true], id: 'call_a'))
            ->push(self::toolCall('cotar_frete', [
                'cep_origem' => '17500000', 'cep_destino' => '86020000', 'peso_kg' => 5000000,
                'valor_mercadoria' => 100, 'volumes' => 1, 'numero_nf' => '',
            ], id: 'call_b'))
            ->push(self::text('Não deu.')),
        ]);

        $id = $this->send('contrata a 1')->json('data.id');

        $errors = SupportAiTurn::where('conversation_id', $id)->where('role', 'tool')->orderBy('id')->get()
            ->map(fn ($t) => json_decode($t->content['content'], true)['erro'] ?? null)->all();
        // Antes: o id "1" ia para a coluna uuid e virava "Falha interna".
        $this->assertSame('Cotação não encontrada', $errors[0]);
        $this->assertStringContainsString('Peso precisa estar entre', $errors[1]);
    }

    public function test_empty_answer_after_creating_something_goes_to_the_admin(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('cotar_frete', [
                'cep_origem' => '17500000', 'cep_destino' => '86020000', 'peso_kg' => 30,
                'valor_mercadoria' => 2500, 'volumes' => 1, 'numero_nf' => '',
            ]))
            ->push(['choices' => [['message' => ['role' => 'assistant', 'content' => ''], 'finish_reason' => 'length']]]),
        ]);

        $response = $this->send('cotar 30 kg de 17500-000 para 86020-000, R$ 2.500');

        // "Pode repetir?" faria o usuário cotar de novo sem saber da cotação criada.
        $response->assertJsonPath('data.status', 'humano');
        $this->assertStringContainsString('administrador', $response->json('data.messages.1.body'));
        $this->assertValidTranscript($response->json('data.id'));
    }

    public function test_empty_answer_after_only_reading_asks_to_repeat(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('listar_contratacoes', ['status' => 'todas']))
            ->push(['choices' => [['message' => ['role' => 'assistant', 'content' => ''], 'finish_reason' => 'stop']]]),
        ]);

        $response = $this->send('o que contratei?');

        $response->assertJsonPath('data.status', 'ia');
        $this->assertStringContainsString('Pode repetir', $response->json('data.messages.1.body'));
    }

    public function test_model_looping_on_tools_is_cut_and_handed_off(): void
    {
        $loop = Http::sequence();
        for ($i = 0; $i < 10; $i++) {
            $loop->push(self::toolCall('listar_contratacoes', ['status' => 'todas'], id: "call_{$i}"));
        }
        Http::fake(['openrouter.ai/*' => $loop]);

        $response = $this->send('lista tudo');

        $this->assertCount(6, $this->providerRequests());
        $response->assertJsonPath('data.status', 'humano');
        $this->assertValidTranscript($response->json('data.id'));
    }

    public function test_content_filter_hands_off(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response(['choices' => [[
            'message' => ['role' => 'assistant', 'content' => ''], 'finish_reason' => 'content_filter',
        ]]])]);

        $response = $this->send('mensagem bloqueada');

        $response->assertJsonPath('data.status', 'humano');
        $this->assertValidTranscript($response->json('data.id'));
    }

    public function test_handoff_tool_moves_the_conversation_to_the_admin(): void
    {
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(self::toolCall('transferir_para_atendente', ['motivo' => 'Avaria na entrega']))
            ->push(self::text('Passei para o administrador.')),
        ]);

        $id = $this->send('minha carga chegou quebrada')
            ->assertJsonPath('data.status', 'humano')
            ->assertJsonPath('data.messages.1.body', 'Passei para o administrador.')
            ->json('data.id');

        // Com o administrador, nenhuma chamada nova ao provedor.
        $this->send('alguém aí?');
        $this->assertCount(2, $this->providerRequests());
        $this->assertSame('humano', SupportConversation::find($id)->status);
    }

    public function test_empty_answer_gets_a_fallback_text(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response(['choices' => [[
            'message' => ['role' => 'assistant', 'content' => '   '], 'finish_reason' => 'stop',
        ]]])]);

        $response = $this->send('oi');

        $this->assertStringContainsString('Não consegui concluir', $response->json('data.messages.1.body'));
        $this->assertValidTranscript($response->json('data.id'));
    }

    public function test_malformed_provider_response_falls_back_to_rules(): void
    {
        Http::fake(['openrouter.ai/*' => Http::response('<html>Bad Gateway</html>', 200)]);

        $response = $this->send('nota 000001');

        $this->assertStringContainsString('NF 000001', $response->json('data.messages.1.body'));
    }

    /** Resultado do cotar_frete que já está no histórico enviado ao provedor. */
    private function quoteResult(Request $request): array
    {
        foreach ($request['messages'] as $message) {
            if ($message['role'] === 'tool' && str_contains($message['content'], 'cotacao_id')) {
                return json_decode($message['content'], true);
            }
        }
        $this->fail('cotação não está no histórico');
    }
}
