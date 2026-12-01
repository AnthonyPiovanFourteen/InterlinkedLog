<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * Garantias que no MySQL vinham de graça pela collation e no PostgreSQL
 * passaram a ser explícitas (migration postgres_text_matching).
 */
class PostgresBehaviorTest extends ApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        if (DB::connection()->getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Comportamento específico do PostgreSQL');
        }
    }

    public function test_malformed_id_in_url_is_not_found_instead_of_server_error(): void
    {
        $this->getJson('/api/v1/contracts/nao-e-um-uuid', $this->authHeaders())
            ->assertNotFound();
        $this->getJson('/api/v1/quotations/123', $this->authHeaders())
            ->assertNotFound();
    }

    public function test_malformed_id_in_body_is_validation_error(): void
    {
        $this->postJson('/api/v1/contracts', [
            'quotation_id' => 'abc',
            'carrier_id' => 'def',
        ], $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonValidationErrors(['quotation_id', 'carrier_id'], 'errors');
    }

    public function test_login_ignores_email_case(): void
    {
        $this->postJson('/api/v1/login', [
            'email' => 'Admin@Interlinked.IO',
            'password' => 'admin123',
        ])->assertOk();
    }

    public function test_email_is_unique_regardless_of_case(): void
    {
        $this->expectException(QueryException::class);

        User::withoutGlobalScopes()->create([
            'id' => Str::orderedUuid()->toString(),
            'company_id' => $this->adminCompanyId,
            'name' => 'Duplicado',
            'email' => 'ADMIN@interlinked.io',
            'password' => bcrypt('x'),
            'role' => 'Usuário',
            'status' => 'Ativo',
        ]);
    }

    public function test_quotation_search_ignores_accent_and_case(): void
    {
        // CEP 17500 → Marília/SP pelo mapa local.
        $this->createQuotation(null, ['destination_cep' => '17500-000', 'nf_number' => '000777']);

        $semAcento = $this->getJson('/api/v1/quotations?search=marilia', $this->authHeaders())
            ->assertOk()
            ->json('data');

        $this->assertContains('000777', array_column($semAcento, 'nf_number'));
    }

    public function test_lowercase_uf_in_route_still_quotes(): void
    {
        // No MySQL "pr" casava com "PR" pela collation; aqui é explícito.
        $carrier = $this->createCarrier(['name' => 'UF Minúscula']);
        $this->createFreightTable($carrier['id'], [
            'routes' => [['city' => 'Londrina', 'state' => 'pr', 'deadline' => 2]],
        ]);

        $results = $this->createQuotation()['results'];

        $this->assertContains($carrier['id'], array_column($results, 'carrier_id'));
        $this->assertSame(0, DB::table('freight_table_routes')->where('destination_uf', 'pr')->count(), 'gravada em maiúsculas');
    }

    public function test_cep_service_network_failure_is_503_not_500(): void
    {
        Http::fake(fn () => throw new ConnectionException('timeout'));

        $this->postJson('/api/v1/quotations', [
            'nf_number' => '1', 'sender_cnpj' => '1', 'receiver_cnpj' => '2',
            'origin_cep' => '01000-000', 'destination_cep' => '13560-000',
            'weight' => 10, 'boxes' => 1, 'volume' => 0.1, 'cargo_value' => 100,
        ], $this->authHeaders())->assertStatus(503);
    }

    public function test_route_index_uses_normalized_city(): void
    {
        $indexes = collect(DB::select(
            "SELECT indexdef FROM pg_indexes WHERE indexname = 'freight_table_routes_destination_key_index'"
        ))->pluck('indexdef')->all();

        $this->assertCount(1, $indexes);
        $this->assertStringContainsString('immutable_unaccent', $indexes[0]);
    }
}
