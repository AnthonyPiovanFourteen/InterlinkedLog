<?php

namespace App\Infrastructure\Support;

use App\Domain\Services\AssistantDiagnostics;
use App\Domain\Services\ChatCompletionClient;

/**
 * "Testar IA" na tela de configuração: uma chamada curta com as MESMAS
 * ferramentas do chat. Assim o teste só passa se o provedor e o modelo
 * aceitam o que o chat de fato envia.
 */
class LlmDiagnostics implements AssistantDiagnostics
{
    public function __construct(
        private ChatCompletionClient $client,
        private SupportToolbox $toolbox,
    ) {}

    public function describe(): array
    {
        $configured = $this->client->configured();

        return [
            'engine' => $configured ? 'ia' : 'regras',
            'provider' => $configured ? $this->client->provider() : null,
            'model' => $configured ? $this->client->resolvedModel() : null,
            'fallback_provider' => $configured ? $this->client->fallbackProvider() : null,
        ];
    }

    public function test(): array
    {
        if (! $this->client->configured()) {
            return ['ok' => false, 'message' => 'Sem LLM_API_KEY no servidor: o chat responde pelo assistente por regras.', 'latency_ms' => 0];
        }

        $started = microtime(true);
        try {
            $result = $this->client->chat(
                [['role' => 'user', 'content' => 'Teste de conexão. Responda apenas: OK']],
                $this->toolbox->definitions(),
                maxTokens: 50,
            );
        } catch (AiProviderException $e) {
            return ['ok' => false, 'message' => $e->getMessage(), 'latency_ms' => (int) ((microtime(true) - $started) * 1000)];
        }

        $model = (string) ($result['model'] ?? $this->client->resolvedModel());
        $provider = (string) ($result['provider'] ?? $this->client->provider());
        $reserve = $provider !== '' && $provider !== $this->client->provider() ? " (reserva: {$provider})" : '';

        return [
            'ok' => true,
            'message' => "{$model}{$reserve} respondeu",
            'latency_ms' => (int) ((microtime(true) - $started) * 1000),
        ];
    }
}
