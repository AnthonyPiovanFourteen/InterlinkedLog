<?php

namespace App\Infrastructure\Support;

use App\Domain\Services\ChatCompletionClient;
use Illuminate\Support\Facades\Log;

/**
 * Cadeia de provedores: tenta o primeiro configurado e, se ele falhar, o
 * seguinte. Cada tentativa recebe uma fatia do prazo para o próximo ainda ter
 * tempo. A conversa e as ferramentas são as mesmas — trocar de provedor no
 * meio não reexecuta nada.
 */
class FailoverOpenAiClient implements ChatCompletionClient
{
    /** @var OpenAiCompatibleClient[] */
    private array $clients;

    /** @param  OpenAiCompatibleClient[]  $clients */
    public function __construct(array $clients)
    {
        $this->clients = array_values(array_filter(
            $clients,
            fn (OpenAiCompatibleClient $client) => $client->configured(),
        ));
    }

    public function configured(): bool
    {
        return $this->clients !== [];
    }

    public function provider(): string
    {
        return ($this->clients[0] ?? null)?->provider() ?? '';
    }

    public function resolvedModel(): string
    {
        return ($this->clients[0] ?? null)?->resolvedModel() ?? '';
    }

    public function fallbackProvider(): ?string
    {
        return isset($this->clients[1]) ? $this->clients[1]->provider() : null;
    }

    public function timeout(): float
    {
        if ($this->clients === []) {
            return 0.0;
        }

        return max(array_map(fn (OpenAiCompatibleClient $c) => $c->timeout(), $this->clients));
    }

    public function chat(array $messages, array $tools = [], int $maxTokens = 2000, ?float $budget = null): array
    {
        if ($this->clients === []) {
            throw new AiProviderException('IA não configurada (LLM_API_KEY)');
        }

        $deadline = microtime(true) + ($budget ?? $this->timeout());
        $last = null;
        $total = count($this->clients);

        foreach ($this->clients as $index => $client) {
            $remaining = $deadline - microtime(true);
            if ($remaining <= 1.0) {
                break;
            }

            // Divide o que sobrou entre os provedores restantes: se o
            // principal estourar o tempo, a reserva ainda tem uma chance.
            $slice = max(1.0, $remaining / ($total - $index));

            try {
                $result = $client->chat($messages, $tools, $maxTokens, $slice);
                $result['provider'] = $client->provider();
                $result['model'] = $client->resolvedModel();

                return $result;
            } catch (AiProviderException $e) {
                $last = $e;
                Log::warning('IA: provedor falhou; tentando o próximo', [
                    'provider' => $client->provider(),
                    'error' => $e->getMessage(),
                ]);
            }
        }

        throw $last ?? new AiProviderException('Nenhum provedor de IA disponível');
    }
}
