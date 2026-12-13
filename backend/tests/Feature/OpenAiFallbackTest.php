<?php

namespace Tests\Feature;

use App\Models\SupportAiTurn;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;

/**
 * Redundância de provedor: OpenRouter principal e Google AI Studio como
 * reserva. O fallback não pode repetir ferramenta já executada.
 */
class OpenAiFallbackTest extends ApiTestCase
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
            'services.llm.fallback_provider' => 'gemini',
            'services.llm.fallback_api_key' => 'AIza-teste',
            'services.llm.fallback_model' => null,
            'services.llm.fallback_base_url' => null,
            'services.llm.timeout' => 30,
        ]);
    }

    private function send(string $message)
    {
        return $this->postJson('/api/v1/support/chat', ['message' => $message], $this->authHeaders())
            ->assertCreated();
    }

    private static function text(string $content): array
    {
        return ['choices' => [['message' => ['role' => 'assistant', 'content' => $content], 'finish_reason' => 'stop']]];
    }

    private static function toolCall(string $name, array $arguments, string $id = 'call_1'): array
    {
        return ['choices' => [['message' => [
            'role' => 'assistant',
            'content' => null,
            'tool_calls' => [[
                'id' => $id,
                'type' => 'function',
                'function' => ['name' => $name, 'arguments' => json_encode($arguments)],
            ]],
        ], 'finish_reason' => 'tool_calls']]];
    }

    public function test_primary_failure_uses_gemini_fallback(): void
    {
        Http::fake([
            'openrouter.ai/*' => Http::response(['error' => ['message' => 'Internal error']], 500),
            'generativelanguage.googleapis.com/*' => Http::response(self::text('Resposta da reserva.')),
        ]);

        $this->send('oi')->assertJsonPath('data.messages.1.body', 'Resposta da reserva.');

        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'openrouter.ai'));
        Http::assertSent(fn (Request $r) => $r->url() === 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
            && $r->hasHeader('Authorization', 'Bearer AIza-teste')
            && $r['model'] === 'gemini-flash-latest');
    }

    public function test_both_providers_down_falls_back_to_rules(): void
    {
        Http::fake([
            'openrouter.ai/*' => Http::response(['error' => ['message' => 'Internal error']], 500),
            'generativelanguage.googleapis.com/*' => Http::response(['error' => ['message' => 'Unavailable']], 503),
        ]);

        $response = $this->send('nota 000001');

        // As regras respondem com os dados reais, sem deixar o usuário sem resposta.
        $this->assertStringContainsString('NF 000001', $response->json('data.messages.1.body'));
    }

    public function test_fallback_does_not_repeat_a_tool_that_already_ran(): void
    {
        Http::fake([
            'openrouter.ai/*' => Http::sequence()
                ->push(self::toolCall('listar_contratacoes', ['status' => 'todas']))
                ->push(['error' => ['message' => 'Internal error']], 500),
            'generativelanguage.googleapis.com/*' => Http::response(self::text('A reserva respondeu.')),
        ]);

        $response = $this->send('o que eu contratei?');
        $response->assertJsonPath('data.messages.1.body', 'A reserva respondeu.');

        $conversationId = $response->json('data.id');
        $this->assertSame(1, SupportAiTurn::where('conversation_id', $conversationId)
            ->where('role', 'tool')->count());

        // A reserva recebeu a resposta da ferramenta, não uma nova chamada para executá-la.
        $gemini = collect(Http::recorded())
            ->first(fn (array $pair) => str_contains($pair[0]->url(), 'generativelanguage'));
        $this->assertNotNull($gemini);
        $messages = $gemini[0]['messages'];
        $this->assertTrue(collect($messages)->contains(fn (array $m) => ($m['role'] ?? '') === 'tool'));
    }

    public function test_settings_show_the_fallback_provider(): void
    {
        $this->getJson('/api/v1/support/settings', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.assistant.engine', 'ia')
            ->assertJsonPath('data.assistant.provider', 'openrouter')
            ->assertJsonPath('data.assistant.fallback_provider', 'gemini');
    }
}
