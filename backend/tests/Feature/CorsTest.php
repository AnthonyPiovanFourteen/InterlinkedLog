<?php

namespace Tests\Feature;

use Tests\TestCase;

class CorsTest extends TestCase
{
    public function test_cors_does_not_allow_arbitrary_origins(): void
    {
        $allowed = config('cors.allowed_origins')[0];

        $response = $this->withHeaders(['Origin' => 'https://evil.example'])
            ->postJson('/api/v1/login', []);

        // Com uma única origem permitida, o php-cors devolve essa origem fixa
        // em todas as respostas. O navegador de evil.example não consegue ler
        // a resposta porque o ACAO não é a origem dela (e não é "*").
        $response->assertHeader('Access-Control-Allow-Origin', $allowed);
        $this->assertNotSame('https://evil.example', $response->headers->get('Access-Control-Allow-Origin'));
        $this->assertNotSame('*', $response->headers->get('Access-Control-Allow-Origin'));
    }

    public function test_cors_allows_the_configured_origin(): void
    {
        $origin = config('cors.allowed_origins')[0];

        $response = $this->withHeaders(['Origin' => $origin])
            ->postJson('/api/v1/login', []);

        $response->assertHeader('Access-Control-Allow-Origin', $origin);
    }
}
