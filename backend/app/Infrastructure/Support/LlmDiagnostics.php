<?php

namespace App\Infrastructure\Support;

use App\Domain\Services\AssistantDiagnostics;

/**
 * "Testar IA" na tela de configuração: uma chamada curta com as MESMAS
 * ferramentas do chat. Assim o teste só passa se o provedor e o modelo
 * aceitam o que o chat de fato envia.
 */
class LlmDiagnostics implements AssistantDiagnostics
{
    public function __construct(
        private OpenAiCompatibleClient $client,
        private SupportToolbox $toolbox,
    ) {}

    public function describe(): array
    {
        $configured = $this->client->configured();

        return [
            'engine' => $configured ? 'ia' : 'regras',
            'provider' => $configured ? $this->client->provider() : null,
            'model' => $configured ? $this->client->resolvedModel() : null,
        ];
    }

    public function test(): array
    {
        if (! $this->client->configured()) {
            return ['ok' => false, 'message' => 'Sem LLM_API_KEY no servidor: o chat responde pelo assistente por regras.', 'latency_ms' => 0];
        }

        $started = microtime(true);
        try {
            $this->client->chat(
                [['role' => 'user', 'content' => 'Teste de conexão. Responda apenas: OK']],
                $this->toolbox->definitions(),
                maxTokens: 50,
            );
        } catch (AiProviderException $e) {
            return ['ok' => false, 'message' => $e->getMessage(), 'latency_ms' => (int) ((microtime(true) - $started) * 1000)];
        }

        return [
            'ok' => true,
            'message' => "{$this->client->resolvedModel()} respondeu",
            'latency_ms' => (int) ((microtime(true) - $started) * 1000),
        ];
    }
}
