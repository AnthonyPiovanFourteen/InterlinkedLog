<?php

namespace App\Infrastructure\Support;

use App\Domain\Services\ChatCompletionClient;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;

/**
 * Cliente de chat no formato da API da OpenAI (/chat/completions com tools),
 * que é o que OpenRouter, Google AI Studio (Gemini) e vários outros aceitam.
 * Trocar de provedor é trocar variável de ambiente, não código:
 *
 *   LLM_PROVIDER=openrouter  LLM_API_KEY=sk-or-...   (modelo padrão: openrouter/free)
 *   LLM_PROVIDER=gemini      LLM_API_KEY=AIza...     (modelo padrão: gemini-flash-latest)
 *   LLM_PROVIDER=custom      LLM_BASE_URL=...  LLM_MODEL=...
 *
 * A chave fica só no servidor; o navegador nunca a vê.
 */
class OpenAiCompatibleClient implements ChatCompletionClient
{
    /** @var array<string, array{base_url: string, model: string}> */
    public const PROVIDERS = [
        // Roteador gratuito do OpenRouter: escolhe um modelo gratuito que
        // aceita ferramentas. Não quebra quando a lista de gratuitos muda.
        'openrouter' => ['base_url' => 'https://openrouter.ai/api/v1', 'model' => 'openrouter/free'],
        // Endpoint compatível com OpenAI do Gemini (Google AI Studio). O
        // alias "latest" acompanha o Flash mais recente.
        'gemini' => ['base_url' => 'https://generativelanguage.googleapis.com/v1beta/openai', 'model' => 'gemini-flash-latest'],
    ];

    public function __construct(
        private string $provider,
        private ?string $apiKey,
        private ?string $model = null,
        private ?string $baseUrl = null,
        private float $timeout = 60,
        private string $appUrl = '',
    ) {}

    public function configured(): bool
    {
        return (string) $this->apiKey !== '' && $this->resolvedBaseUrl() !== '' && $this->resolvedModel() !== '';
    }

    public function timeout(): float
    {
        return $this->timeout;
    }

    public function resolvedModel(): string
    {
        return (string) ($this->model ?: (self::PROVIDERS[$this->provider]['model'] ?? ''));
    }

    private function resolvedBaseUrl(): string
    {
        return rtrim((string) ($this->baseUrl ?: (self::PROVIDERS[$this->provider]['base_url'] ?? '')), '/');
    }

    /**
     * Uma chamada de /chat/completions. Devolve a mensagem do assistente e o
     * motivo de parada.
     *
     * @param  array<int, array<string, mixed>>  $messages  com o system prompt já incluído
     * @param  array<int, array{name: string, description: string, parameters: array}>  $tools
     * @param  float|null  $budget  segundos para a chamada inteira, novas tentativas incluídas
     * @return array{message: array<string, mixed>, finish_reason: string}
     *
     * @throws AiProviderException
     */
    public function chat(array $messages, array $tools = [], int $maxTokens = 2000, ?float $budget = null): array
    {
        if (! $this->configured()) {
            throw new AiProviderException('IA não configurada (LLM_API_KEY)');
        }

        $body = [
            'model' => $this->resolvedModel(),
            'messages' => array_map(fn (array $m) => $this->forProvider($m), $messages),
            'max_tokens' => $maxTokens,
        ];
        if ($this->provider === 'gemini') {
            // O Google recomenda manter a temperatura padrão (1.0) nos Gemini 3:
            // abaixo disso podem entrar em loop. O raciocínio, que não dá para
            // desligar, fica no nível baixo e gasta menos do limite de tokens.
            $body['reasoning_effort'] = 'low';
            $body['max_tokens'] = $maxTokens * 2;
        } else {
            // Respostas mais estáveis no uso de ferramentas.
            $body['temperature'] = 0.2;
        }
        if ($tools !== []) {
            $body['tools'] = array_map(fn (array $t) => ['type' => 'function', 'function' => $t], $tools);
            $body['tool_choice'] = 'auto';
        }

        $deadline = microtime(true) + min($budget ?? $this->timeout, $this->timeout);
        for ($attempt = 1; ; $attempt++) {
            try {
                $response = Http::withToken((string) $this->apiKey)
                    ->withHeaders($this->provider === 'openrouter'
                        // Identificação opcional do app no painel do OpenRouter.
                        ? array_filter(['HTTP-Referer' => $this->appUrl, 'X-Title' => 'InterlinkedLog'])
                        : [])
                    ->acceptJson()
                    ->timeout(max(1, (int) ceil($deadline - microtime(true))))
                    ->post($this->resolvedBaseUrl().'/chat/completions', $body);
            } catch (ConnectionException $e) {
                throw new AiProviderException('Sem conexão com o provedor de IA: '.$e->getMessage());
            }

            // Modelos gratuitos limitam requisições por minuto: até duas novas
            // tentativas curtas, se ainda couberem no prazo.
            $transient = in_array($response->status(), [429, 502, 503], true);
            if (! $transient || $attempt >= 3 || $deadline - microtime(true) < 2.0 * $attempt + 5) {
                break;
            }
            Sleep::for(1500 * $attempt)->milliseconds();
        }

        $data = $response->json();
        if ($response->failed() || ! is_array($data) || isset($data['error'])) {
            $error = is_array($data) ? ($data['error']['message'] ?? $data['error'] ?? $data[0]['error']['message'] ?? null) : null;
            throw new AiProviderException(sprintf(
                'Provedor de IA respondeu %d%s',
                $response->status(),
                is_string($error) ? ": {$error}" : '',
            ));
        }

        $choice = $data['choices'][0] ?? null;
        if (! is_array($choice) || ! is_array($choice['message'] ?? null)) {
            throw new AiProviderException('Resposta do provedor de IA sem conteúdo');
        }

        return [
            'message' => $choice['message'],
            'finish_reason' => (string) ($choice['finish_reason'] ?? 'stop'),
            'provider' => $this->provider,
            'model' => $this->resolvedModel(),
        ];
    }

    public function provider(): string
    {
        return $this->provider;
    }

    public function fallbackProvider(): ?string
    {
        return null;
    }

    /**
     * Campos próprios de cada provedor ficam só com ele: a assinatura de
     * raciocínio do Gemini (extra_content) e a do OpenRouter
     * (reasoning_details). Se o provedor for trocado no meio de uma conversa,
     * o novo não recebe campos que não conhece.
     */
    private function forProvider(array $message): array
    {
        $foreign = match ($this->provider) {
            'openrouter' => ['extra_content'],
            'gemini' => ['reasoning_details'],
            default => ['extra_content', 'reasoning_details'],
        };

        $message = array_diff_key($message, array_flip($foreign));
        if (isset($message['tool_calls']) && is_array($message['tool_calls'])) {
            $message['tool_calls'] = array_map(
                fn ($call) => is_array($call) ? array_diff_key($call, array_flip($foreign)) : $call,
                $message['tool_calls'],
            );
        }

        return $message;
    }
}
