<?php

namespace Tests\Feature;

use App\Domain\Entities\Cnpj;
use App\Domain\Services\CompanyWebhook;
use App\Infrastructure\Integrations\OutboundUrlGuard;
use App\Models\Company;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

abstract class ApiTestCase extends TestCase
{
    use RefreshDatabase;

    protected string $adminToken;

    protected string $adminCompanyId;

    protected function setUp(): void
    {
        parent::setUp();
        // Nenhum teste fala com a internet: toda chamada externa (Receita,
        // ViaCEP, provedor de IA, webhooks) precisa estar simulada.
        Http::preventStrayRequests();
        $this->app->instance('request', Request::create('/'));
        Cache::flush();
        $this->seed();

        $login = $this->postJson('/api/v1/login', [
            'email' => 'admin@interlinked.io',
            'password' => 'admin123',
        ]);
        $login->assertOk();

        $this->adminToken = $login->json('token');
        $this->adminCompanyId = $login->json('user.company_id');
    }

    /**
     * DNS controlado pelo teste para a proteção contra SSRF: host não
     * listado resolve para um IP público de documentação.
     *
     * @param  array<string, string[]>  $hosts
     */
    protected function fakeDns(array $hosts = []): void
    {
        $this->app->instance(OutboundUrlGuard::class, new OutboundUrlGuard(
            fn (string $host) => $hosts[$host] ?? ['93.184.216.34'],
        ));
        // O envio é singleton e guarda o verificador: precisa ser recriado.
        $this->app->forgetInstance(CompanyWebhook::class);
    }

    protected function authHeaders(?string $token = null): array
    {
        return ['Authorization' => 'Bearer '.($token ?? $this->adminToken)];
    }

    protected function createTenant(string $email, string $name = 'Usuário Tenant'): array
    {
        $company = Company::create([
            'id' => Str::orderedUuid()->toString(),
            'name' => 'Empresa '.$name,
            'cnpj' => '99.999.999/0001-99',
            'type' => 'Enterprise',
        ]);

        User::create([
            'id' => Str::orderedUuid()->toString(),
            'company_id' => $company->id,
            'name' => $name,
            'email' => $email,
            'password' => bcrypt('admin123'),
            'role' => 'Admin',
            'status' => 'Ativo',
        ]);

        $login = $this->postJson('/api/v1/login', [
            'email' => $email,
            'password' => 'admin123',
        ]);
        $login->assertOk();

        return [
            'token' => $login->json('token'),
            'company_id' => $login->json('user.company_id'),
            'company' => $company,
        ];
    }

    /** Usuário não-admin no MESMO tenant do admin, para testar autorização. */
    protected function createTenantUser(string $email, string $name = 'Operador'): array
    {
        User::create([
            'id' => Str::orderedUuid()->toString(),
            'company_id' => $this->adminCompanyId,
            'name' => $name,
            'email' => $email,
            'password' => bcrypt('admin123'),
            'role' => 'Usuário',
            'status' => 'Ativo',
        ]);

        $login = $this->postJson('/api/v1/login', ['email' => $email, 'password' => 'admin123']);
        $login->assertOk();

        return ['token' => $login->json('token'), 'company_id' => $login->json('user.company_id')];
    }

    protected function createQuotation(?string $token = null, array $overrides = []): array
    {
        $response = $this->postJson('/api/v1/quotations', array_merge([
            'nf_number' => '000100',
            'sender_cnpj' => '12.345.678/0001-99',
            'receiver_cnpj' => '98.765.432/0001-88',
            'origin_cep' => '01000-000',
            'destination_cep' => '86020-000',
            'weight' => 45,
            'boxes' => 10,
            'volume' => 0.15,
            'cargo_value' => 5000,
        ], $overrides), $this->authHeaders($token));

        $response->assertStatus(201);

        return $response->json('data');
    }

    private int $carrierSequence = 0;

    /**
     * CNPJ fictício com dígito verificador válido e raiz própria: o cadastro
     * único recusa CNPJ inválido e raiz repetida.
     */
    protected function validCnpj(int $seed, int $branch = 1): string
    {
        $base = sprintf('%08d%04d', 10000000 + $seed, $branch);
        foreach ([12, 13] as $length) {
            $weights = $length === 12
                ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
                : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
            $sum = 0;
            foreach (str_split($base) as $i => $digit) {
                $sum += (int) $digit * $weights[$i];
            }
            $base .= ($sum % 11) < 2 ? 0 : 11 - ($sum % 11);
        }

        return Cnpj::format($base);
    }

    protected function createCarrier(array $overrides = [], ?string $token = null): array
    {
        $sequence = ++$this->carrierSequence;

        $response = $this->postJson('/api/v1/carriers', array_merge([
            'name' => 'Transportadora Teste '.$sequence,
            'cnpj' => $this->validCnpj($sequence),
            'origin_city' => 'São Paulo',
            'origin_state' => 'SP',
        ], $overrides), $this->authHeaders($token));

        $response->assertStatus(201);

        return $response->json('data');
    }

    protected function createFreightTable(
        string $carrierId,
        array $overrides = [],
        ?string $token = null,
    ): array {
        $response = $this->postJson('/api/v1/freight-tables', array_merge([
            'name' => 'Tabela Teste',
            'carrier_id' => $carrierId,
            'origin_city' => 'São Paulo',
            'validity_start' => '2026-01-01',
            'validity_end' => '2026-12-31',
            'routes' => [['city' => 'Londrina', 'state' => 'PR', 'deadline' => 2]],
            'weight_ranges' => [['start' => 0, 'end' => 100, 'value' => 150]],
            'fees' => [],
        ], $overrides), $this->authHeaders($token));

        $response->assertStatus(201);

        $table = $response->json('data');

        $this->patchJson('/api/v1/freight-tables/'.$table['id'], [
            'status' => 'Ativa',
        ], $this->authHeaders($token))->assertOk();

        return $table;
    }
}
