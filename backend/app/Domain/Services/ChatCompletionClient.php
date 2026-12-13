<?php

namespace App\Domain\Services;

/**
 * Cliente de chat no formato da OpenAI (com tools). A implementação pode ser
 * um provedor só ou uma cadeia com provedor de reserva.
 */
interface ChatCompletionClient
{
    public function configured(): bool;

    public function timeout(): float;

    public function resolvedModel(): string;

    public function provider(): string;

    /** Provedor de reserva, quando a implementação é uma cadeia. */
    public function fallbackProvider(): ?string;

    /**
     * @param  array<int, array<string, mixed>>  $messages  com o system prompt já incluído
     * @param  array<int, array{name: string, description: string, parameters: array}>  $tools
     * @param  float|null  $budget  segundos para a chamada inteira
     * @return array{message: array<string, mixed>, finish_reason: string, provider?: string, model?: string}
     */
    public function chat(array $messages, array $tools = [], int $maxTokens = 2000, ?float $budget = null): array;
}
