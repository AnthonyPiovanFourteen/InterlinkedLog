<?php

namespace Tests\Feature;

use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/**
 * Configuração do atendimento: qual IA responde o chat (definida no servidor)
 * e o webhook para o sistema da empresa.
 */
class SupportSettingsTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['services.llm.api_key' => null, 'services.llm.provider' => 'openrouter', 'services.llm.model' => null]);
        $this->fakeDns();
    }

    public function test_without_api_key_the_chat_is_answered_by_rules(): void
    {
        $this->getJson('/api/v1/support/settings', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.assistant.engine', 'regras')
            ->assertJsonPath('data.assistant.provider', null);

        $this->postJson('/api/v1/support/settings/ai-test', [], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.ok', false);
    }

    public function test_api_key_never_leaves_the_server(): void
    {
        config(['services.llm.api_key' => 'sk-or-v1-segredo-do-servidor']);

        $response = $this->getJson('/api/v1/support/settings', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.assistant.engine', 'ia')
            ->assertJsonPath('data.assistant.provider', 'openrouter')
            ->assertJsonPath('data.assistant.model', 'openrouter/free');

        $this->assertStringNotContainsString('segredo-do-servidor', $response->getContent());
    }

    public function test_ai_test_reports_what_the_provider_said(): void
    {
        config(['services.llm.api_key' => 'sk-or-v1-teste']);
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(['choices' => [['message' => ['role' => 'assistant', 'content' => 'OK'], 'finish_reason' => 'stop']]])
            ->push(['error' => ['message' => 'No auth credentials found', 'code' => 401]], 401),
        ]);

        $this->postJson('/api/v1/support/settings/ai-test', [], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.ok', true)
            ->assertJsonPath('data.model', 'openrouter/free');

        $failed = $this->postJson('/api/v1/support/settings/ai-test', [], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.ok', false);
        $this->assertStringContainsString('401', $failed->json('data.message'));
        $this->assertStringContainsString('No auth credentials', $failed->json('data.message'));

        // O teste manda as mesmas ferramentas do chat: só passa se o provedor
        // aceita o que o chat de fato envia.
        Http::assertSent(fn (Request $r) => array_column(array_column($r['tools'], 'function'), 'name') === [
            'consultar_entrega', 'listar_contratacoes', 'cotar_frete', 'contratar_frete', 'transferir_para_atendente',
        ] && $r->hasHeader('Authorization', 'Bearer sk-or-v1-teste'));
    }

    public function test_webhook_secret_is_shown_in_full_only_when_generated(): void
    {
        $created = $this->putJson('/api/v1/support/settings', [
            'webhook_url' => 'https://erp.exemplo.com.br/interlinkedlog',
        ], $this->authHeaders())->assertOk();

        $secret = $created->json('data.webhook.secret');
        $this->assertStringStartsWith('whsec_', $secret);
        $this->assertGreaterThan(40, strlen($secret));

        $this->getJson('/api/v1/support/settings', $this->authHeaders())
            ->assertJsonPath('data.webhook.configured', true)
            ->assertJsonPath('data.webhook.secret', substr($secret, 0, 10).'…');

        // Gerar de novo troca o segredo; tirar a URL apaga.
        $regenerated = $this->putJson('/api/v1/support/settings', ['regenerate_webhook_secret' => true], $this->authHeaders())
            ->json('data.webhook.secret');
        $this->assertNotSame($secret, $regenerated);
        $this->putJson('/api/v1/support/settings', ['webhook_url' => null], $this->authHeaders())
            ->assertJsonPath('data.webhook.configured', false)
            ->assertJsonPath('data.webhook.secret', null);
    }

    public function test_only_admin_changes_settings_and_tests_the_ai(): void
    {
        $user = $this->createTenantUser('operador@interlinked.io');
        $this->putJson('/api/v1/support/settings', ['webhook_url' => 'https://erp.exemplo.com.br/x'], $this->authHeaders())->assertOk();

        $this->putJson('/api/v1/support/settings', ['webhook_url' => null], $this->authHeaders($user['token']))->assertForbidden();
        $this->postJson('/api/v1/support/settings/webhook-test', [], $this->authHeaders($user['token']))->assertForbidden();
        $this->postJson('/api/v1/support/settings/ai-test', [], $this->authHeaders($user['token']))->assertForbidden();

        // Usuário comum vê se há integração, não o endereço nem o segredo.
        $this->getJson('/api/v1/support/settings', $this->authHeaders($user['token']))
            ->assertOk()
            ->assertJsonPath('data.webhook.configured', true)
            ->assertJsonPath('data.webhook.url', null)
            ->assertJsonPath('data.webhook.secret', null);
    }

    public function test_settings_are_per_company(): void
    {
        $this->putJson('/api/v1/support/settings', ['webhook_url' => 'https://erp.exemplo.com.br/a'], $this->authHeaders())->assertOk();
        $tenantB = $this->createTenant('b@interlinked.io');

        $this->getJson('/api/v1/support/settings', $this->authHeaders($tenantB['token']))
            ->assertJsonPath('data.webhook.configured', false);
    }
}
