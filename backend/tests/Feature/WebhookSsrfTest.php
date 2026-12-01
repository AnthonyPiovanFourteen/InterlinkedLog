<?php

namespace Tests\Feature;

use App\Infrastructure\Integrations\OutboundUrlGuard;
use App\Models\Company;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/**
 * O webhook é configurado pelo admin de um cliente e chamado pelo servidor:
 * sem proteção, viraria um jeito de alcançar a rede interna (SSRF).
 */
class WebhookSsrfTest extends ApiTestCase
{
    public function test_private_and_reserved_addresses_are_not_public(): void
    {
        foreach (['127.0.0.1', '10.0.0.5', '172.28.0.3', '192.168.1.10', '169.254.169.254', '0.0.0.0',
            '100.64.1.1', '::1', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:a9fe:a9fe', '::a9fe:a9fe',
            '64:ff9b::a9fe:a9fe', '::ffff:7f00:1', 'nao-e-ip'] as $ip) {
            $this->assertFalse(OutboundUrlGuard::isPublic($ip), "{$ip} deveria ser bloqueado");
        }
        foreach (['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111'] as $ip) {
            $this->assertTrue(OutboundUrlGuard::isPublic($ip), "{$ip} deveria ser aceito");
        }
    }

    public function test_url_rules(): void
    {
        $guard = new OutboundUrlGuard(fn (string $host) => match ($host) {
            'erp.cliente.com.br' => ['93.184.216.34'],
            'interno.cliente.com.br' => ['93.184.216.34', '10.0.0.9'],
            default => [],
        });

        $this->assertNotNull($guard->resolve('https://erp.cliente.com.br/hook'));
        $this->assertSame(8443, $guard->resolve('https://erp.cliente.com.br:8443/hook')['port']);
        // Qualquer IP privado entre os do host já reprova.
        $this->assertNull($guard->resolve('https://interno.cliente.com.br/hook'));
        $this->assertNull($guard->resolve('https://nao-resolve.invalid/hook'));
        $this->assertNull($guard->resolve('https://user:senha@erp.cliente.com.br/hook'));
        $this->assertNull($guard->resolve('ftp://erp.cliente.com.br/hook'));
        $this->assertNull($guard->resolve('https://[::1]/hook'));
        $this->assertNull($guard->resolve('http://169.254.169.254/latest/meta-data'));
        $this->assertNull($guard->resolve('http://[::ffff:a9fe:a9fe]/latest/meta-data/'));

        $this->app['env'] = 'production';
        $this->assertNull($guard->resolve('http://erp.cliente.com.br/hook'), 'Em produção, só HTTPS');
    }

    public function test_internal_webhook_url_is_rejected_on_save(): void
    {
        $this->fakeDns(['backend' => ['172.28.0.3'], 'localhost' => ['127.0.0.1']]);
        Http::fake();

        foreach (['http://backend:8000/up', 'http://localhost/hook', 'http://127.0.0.1:5432', 'http://169.254.169.254/'] as $url) {
            $this->putJson('/api/v1/support/settings', ['webhook_url' => $url], $this->authHeaders())
                ->assertStatus(422)
                ->assertJsonValidationErrors(['webhook_url'], 'errors');
        }

        $this->assertNull(Company::find($this->adminCompanyId)->webhook_url);
        Http::assertNothingSent();
    }

    public function test_dns_changed_after_save_is_checked_again_on_send(): void
    {
        $this->fakeDns();
        $this->putJson('/api/v1/support/settings', ['webhook_url' => 'https://erp.cliente.com.br/hook'], $this->authHeaders())
            ->assertOk();

        // O domínio passa a apontar para a rede interna (DNS rebinding).
        $this->fakeDns(['erp.cliente.com.br' => ['10.0.0.9']]);
        Http::fake();

        $this->postJson('/api/v1/support/settings/webhook-test', [], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.ok', false)
            ->assertJsonPath('data.status', 0);
        Http::assertNothingSent();
    }

    public function test_redirect_is_not_followed(): void
    {
        $this->fakeDns();
        $this->putJson('/api/v1/support/settings', ['webhook_url' => 'https://erp.cliente.com.br/hook'], $this->authHeaders())
            ->assertOk();
        Http::fake(['erp.cliente.com.br/*' => Http::response('', 302, ['Location' => 'http://169.254.169.254/'])]);

        $this->postJson('/api/v1/support/settings/webhook-test', [], $this->authHeaders())
            ->assertJsonPath('data.status', 302)
            ->assertJsonPath('data.ok', false);

        Http::assertSentCount(1);
        Http::assertSent(fn (Request $r) => $r->url() === 'https://erp.cliente.com.br/hook');
    }
}
