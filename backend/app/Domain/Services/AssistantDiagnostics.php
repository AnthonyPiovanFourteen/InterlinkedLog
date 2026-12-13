<?php

namespace App\Domain\Services;

/**
 * Qual IA responde o chat e se ela está respondendo de fato: o administrador
 * confere na tela depois de cadastrar a chave.
 */
interface AssistantDiagnostics
{
    /** @return array{engine: string, provider: string|null, model: string|null, fallback_provider: string|null} */
    public function describe(): array;

    /** @return array{ok: bool, message: string, latency_ms: int} */
    public function test(): array;
}
