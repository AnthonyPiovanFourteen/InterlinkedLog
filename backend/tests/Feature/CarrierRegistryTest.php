<?php

namespace Tests\Feature;

use App\Domain\Entities\Carrier as CarrierEntity;
use App\Domain\Exceptions\CarrierAlreadyRegisteredException;
use App\Domain\Exceptions\CarrierInUseException;
use App\Domain\Repositories\CarrierRepository;
use App\Infrastructure\Persistence\CarrierRegistryConsolidator;
use App\Infrastructure\Repositories\Eloquent\EloquentCarrierRepository;
use App\Models\Carrier;
use App\Models\CarrierCredential;
use App\Models\FreightTable;
use Database\Seeders\CarrierCatalogSeeder;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Cadastro único de transportadoras: uma linha por empresa (raiz de CNPJ),
 * compartilhada pelos tenants.
 */
class CarrierRegistryTest extends ApiTestCase
{
    public function test_same_cnpj_with_or_without_mask_is_rejected_as_duplicate(): void
    {
        $existing = $this->createCarrier(['name' => 'Expresso Original', 'cnpj' => $this->validCnpj(1)]);

        $digits = preg_replace('/\D/', '', $this->validCnpj(1));
        $response = $this->postJson('/api/v1/carriers', [
            'name' => 'Outro Nome Qualquer',
            'cnpj' => $digits,
            'origin_city' => 'Campinas',
            'origin_state' => 'SP',
        ], $this->authHeaders());

        $response->assertStatus(409)
            ->assertJsonPath('data.id', $existing['id']);
    }

    public function test_branch_of_registered_carrier_is_the_same_carrier(): void
    {
        $matriz = $this->createCarrier(['name' => 'Transportes Matriz', 'cnpj' => $this->validCnpj(10)]);

        // Mesma raiz, estabelecimento 0002: filial da mesma empresa.
        $this->postJson('/api/v1/carriers', [
            'name' => 'Transportes Matriz Filial Bauru',
            'cnpj' => $this->validCnpj(10, 2),
            'origin_city' => 'Bauru',
            'origin_state' => 'SP',
        ], $this->authHeaders())
            ->assertStatus(409)
            ->assertJsonPath('data.id', $matriz['id']);
    }

    public function test_name_of_catalog_carrier_without_cnpj_must_be_completed_not_duplicated(): void
    {
        Http::fake(['brasilapi.com.br/*' => Http::response(null, 404)]);
        // A Braspress vem do catálogo de integráveis sem CNPJ.
        $braspress = Carrier::where('name', 'Braspress')->firstOrFail();
        $braspress->update(['cnpj' => '']);

        $this->postJson('/api/v1/carriers', [
            'name' => 'BRASPRESS Ltda.',
            'cnpj' => $this->validCnpj(2),
            'origin_city' => 'São Paulo',
            'origin_state' => 'SP',
        ], $this->authHeaders())
            ->assertStatus(409)
            ->assertJsonPath('data.id', $braspress->id);

        // O caminho certo: completar o CNPJ do cadastro que já existe.
        $this->patchJson('/api/v1/carriers/'.$braspress->id, [
            'cnpj' => preg_replace('/\D/', '', $this->validCnpj(2)),
        ], $this->authHeaders())->assertOk();

        $this->assertSame($this->validCnpj(2), $braspress->fresh()->cnpj);
    }

    public function test_homonym_with_different_cnpj_is_a_different_company(): void
    {
        $this->createCarrier(['name' => 'Transportes Silva', 'cnpj' => $this->validCnpj(3)]);

        $this->createCarrier(['name' => 'Transportes Silva', 'cnpj' => $this->validCnpj(4)]);

        $this->assertSame(2, Carrier::where('name_key', 'transportes silva')->count());
    }

    public function test_invalid_cnpj_is_rejected(): void
    {
        $this->postJson('/api/v1/carriers', [
            'name' => 'Digitada Errado',
            'cnpj' => '11.222.333/0001-82',
            'origin_city' => 'São Paulo',
            'origin_state' => 'SP',
        ], $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonValidationErrors(['cnpj'], 'errors');
    }

    public function test_alphanumeric_cnpj_is_accepted(): void
    {
        // Exemplo oficial da Receita para o CNPJ alfanumérico (julho/2026).
        $carrier = $this->createCarrier(['name' => 'Transportadora Alfanumérica', 'cnpj' => '12abc34501de35']);

        $this->assertSame('12.ABC.345/01DE-35', Carrier::find($carrier['id'])->cnpj);
    }

    public function test_renaming_onto_a_catalog_name_without_cnpj_is_rejected(): void
    {
        Carrier::where('name', 'Jadlog')->update(['cnpj' => '']);
        $carrier = $this->createCarrier(['name' => 'Nome Provisório']);

        $this->patchJson('/api/v1/carriers/'.$carrier['id'], [
            'name' => 'JADLOG',
        ], $this->authHeaders())->assertStatus(409);
    }

    public function test_lookup_finds_carrier_already_registered_by_any_tenant(): void
    {
        $tenantB = $this->createTenant('b@interlinked.io');
        $carrier = $this->createCarrier(['name' => 'Cadastrada Pelo B', 'cnpj' => $this->validCnpj(7)], $tenantB['token']);

        Http::fake();

        $this->getJson('/api/v1/carriers/lookup?cnpj='.urlencode($this->validCnpj(7)), $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.registered.id', $carrier['id'])
            ->assertJsonPath('data.receita', null);

        Http::assertNothingSent();
    }

    public function test_lookup_prefills_from_receita_when_not_registered(): void
    {
        Http::fake([
            'brasilapi.com.br/*' => Http::response([
                'cnpj' => '11222333000181',
                'razao_social' => 'TRANSPORTES EXEMPLO DO BRASIL LTDA',
                'nome_fantasia' => 'EXPRESSO EXEMPLO',
                'municipio' => 'MARILIA',
                'uf' => 'SP',
                'ddd_telefone_1' => '1434330000',
                'email' => 'CONTATO@EXEMPLO.COM.BR',
                'descricao_situacao_cadastral' => 'ATIVA',
            ]),
        ]);

        $this->getJson('/api/v1/carriers/lookup?cnpj='.urlencode($this->validCnpj(13)), $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.registered', null)
            ->assertJsonPath('data.receita.legal_name', 'Transportes Exemplo do Brasil Ltda')
            ->assertJsonPath('data.receita.trade_name', 'Expresso Exemplo')
            ->assertJsonPath('data.receita.city', 'Marilia')
            ->assertJsonPath('data.receita.phone', '(14) 3433-0000')
            ->assertJsonPath('data.receita.email', 'contato@exemplo.com.br');
    }

    public function test_lookup_survives_receita_outage(): void
    {
        Http::fake(['brasilapi.com.br/*' => Http::response(null, 503)]);

        $this->getJson('/api/v1/carriers/lookup?cnpj='.urlencode($this->validCnpj(8)), $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.receita', null)
            ->assertJsonStructure(['message']);
    }

    public function test_carrier_in_use_by_another_tenant_cannot_be_deleted(): void
    {
        $tenantB = $this->createTenant('b@interlinked.io');
        $carrier = $this->createCarrier(['name' => 'Usada Pelo B']);
        $this->createFreightTable($carrier['id'], token: $tenantB['token']);

        // O admin do tenant A não pode apagar, em cascata, a tabela do B.
        $this->deleteJson('/api/v1/carriers/'.$carrier['id'], [], $this->authHeaders())
            ->assertStatus(409)
            ->assertJsonPath('data.usage.freight_tables', 1);

        $this->assertSame(1, FreightTable::withoutGlobalScopes()->where('carrier_id', $carrier['id'])->count());
    }

    public function test_unused_carrier_can_be_deleted(): void
    {
        $carrier = $this->createCarrier();

        $this->deleteJson('/api/v1/carriers/'.$carrier['id'], [], $this->authHeaders())->assertOk();

        $this->assertDatabaseMissing('carriers', ['id' => $carrier['id']]);
    }

    public function test_consolidator_merges_existing_duplicates_and_repoints_references(): void
    {
        $consolidator = new CarrierRegistryConsolidator;
        $consolidator->dropConstraints();

        // O estado que o MySQL permitia: a mesma transportadora três vezes —
        // sem CNPJ, com CNPJ da matriz e com CNPJ de uma filial.
        $withoutCnpj = $this->rawCarrier('Rápido Exemplo', '');
        $matriz = $this->rawCarrier('RAPIDO EXEMPLO LTDA', $this->validCnpj(9), 'Contato Comercial');
        $filial = $this->rawCarrier('Rápido Exemplo Filial Bauru', $this->validCnpj(9, 2));
        // Homônimos com raízes diferentes são empresas diferentes.
        $silvaSp = $this->rawCarrier('Transportes Silva', $this->validCnpj(11));
        $silvaRs = $this->rawCarrier('Transportes Silva', $this->validCnpj(12));

        $table = $this->createFreightTable($withoutCnpj->id);
        CarrierCredential::create([
            'id' => Str::orderedUuid()->toString(),
            'company_id' => $this->adminCompanyId,
            'carrier_id' => $filial->id,
            'gateway' => 'braspress',
            'secrets' => ['usuario' => 'u', 'senha' => 's'],
        ]);

        $report = $consolidator->run();
        $consolidator->addConstraints();

        $this->assertSame(2, $report['merged']);
        $this->assertNull(Carrier::find($withoutCnpj->id));
        $this->assertNull(Carrier::find($filial->id));

        // Fica o cadastro com CNPJ mais antigo, e tudo passa a apontar para ele.
        $survivor = Carrier::find($matriz->id);
        $this->assertSame('Contato Comercial', $survivor->contact_name);
        $this->assertSame($matriz->id, FreightTable::find($table['id'])->carrier_id);
        $this->assertSame(1, CarrierCredential::where('carrier_id', $matriz->id)->count());

        $this->assertNotNull(Carrier::find($silvaSp->id));
        $this->assertNotNull(Carrier::find($silvaRs->id));
    }

    public function test_company_cannot_change_carrier_used_by_another_company(): void
    {
        $tenantB = $this->createTenant('b@interlinked.io');
        $carrier = $this->createCarrier(['name' => 'Compartilhada', 'contact_name' => 'Fulano'], $tenantB['token']);
        // A empresa A usa a transportadora (tem tabela de frete com ela).
        $this->createFreightTable($carrier['id']);

        $headers = $this->authHeaders($tenantB['token']);
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['status' => 'Inativa'], $headers)
            ->assertStatus(409)->assertJsonPath('data.fields', ['status']);
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['name' => 'Outro Nome'], $headers)->assertStatus(409);
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['contact_name' => 'Beltrano'], $headers)->assertStatus(409);

        // Completar o que está em branco e reenviar o que não mudou é permitido.
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", [
            'name' => 'Compartilhada', 'status' => 'Ativa', 'origin_state' => 'sp',
            'legal_name' => 'Compartilhada Transportes Ltda', 'contact_phone' => '(14) 3333-0000',
        ], $headers)->assertOk();

        $model = Carrier::find($carrier['id']);
        $this->assertSame('Ativa', $model->status);
        $this->assertSame('Compartilhada', $model->name);
        $this->assertSame('Compartilhada Transportes Ltda', $model->legal_name);
    }

    public function test_company_edits_carrier_only_it_uses(): void
    {
        $carrier = $this->createCarrier(['name' => 'Só Minha']);
        $this->createFreightTable($carrier['id']);

        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['status' => 'Inativa', 'name' => 'Só Minha Renomeada'], $this->authHeaders())
            ->assertOk();
    }

    public function test_concurrent_duplicate_is_conflict_not_server_error(): void
    {
        $existing = $this->createCarrier(['name' => 'Vencedora', 'cnpj' => $this->validCnpj(20)]);

        // Simula a corrida: a checagem não enxerga a outra requisição, o
        // índice do banco é quem recusa.
        $real = $this->app->make(EloquentCarrierRepository::class);
        $this->app->instance(CarrierRepository::class, new class($real) extends EloquentCarrierRepository
        {
            private int $calls = 0;

            public function __construct(private EloquentCarrierRepository $real) {}

            public function findDuplicate(string $name, string $cnpj, ?string $exceptId = null, string $legalName = ''): ?CarrierEntity
            {
                return $this->calls++ === 0 ? null : $this->real->findDuplicate($name, $cnpj, $exceptId, $legalName);
            }
        });

        $this->postJson('/api/v1/carriers', [
            'name' => 'Perdedora',
            'cnpj' => $this->validCnpj(20, 3),
            'origin_city' => 'Bauru',
            'origin_state' => 'SP',
        ], $this->authHeaders())
            ->assertStatus(409)
            ->assertJsonPath('data.id', $existing['id']);

        // A transação continua utilizável depois da recusa do banco.
        $this->assertSame(1, Carrier::where('name', 'Vencedora')->count());
    }

    public function test_repository_reports_unique_violation_as_domain_exception(): void
    {
        $this->createCarrier(['name' => 'Original', 'cnpj' => $this->validCnpj(21)]);

        $this->expectException(CarrierAlreadyRegisteredException::class);
        app(CarrierRepository::class)->save(CarrierEntity::create(
            id: (string) Str::orderedUuid(),
            name: 'Copia',
            cnpj: $this->validCnpj(21, 2),
            originCity: 'Bauru',
            originState: 'SP',
        ));
    }

    public function test_consolidator_refuses_when_two_duplicates_have_tables_with_same_validity(): void
    {
        $consolidator = new CarrierRegistryConsolidator;
        $consolidator->dropConstraints();

        $this->rawCarrier('Dupla Exemplo', $this->validCnpj(22));
        $dupA = $this->rawCarrier('Dupla Exemplo Filial A', $this->validCnpj(22, 2));
        $dupB = $this->rawCarrier('Dupla Exemplo Filial B', $this->validCnpj(22, 3));
        // As duas duplicatas (não o cadastro que fica) colidiriam entre si.
        $this->createFreightTable($dupA->id, ['name' => 'Tabela A']);
        $this->createFreightTable($dupB->id, ['name' => 'Tabela B']);

        try {
            $consolidator->run();
            $this->fail('Deveria recusar a unificação');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Tabela A', $e->getMessage());
            $this->assertStringContainsString('Tabela B', $e->getMessage());
        }
    }

    public function test_consolidator_keeps_one_credential_per_company_across_duplicates(): void
    {
        $consolidator = new CarrierRegistryConsolidator;
        $consolidator->dropConstraints();

        $kept = $this->rawCarrier('Credencial Exemplo', $this->validCnpj(23));
        $dupA = $this->rawCarrier('Credencial Exemplo A', $this->validCnpj(23, 2));
        $dupB = $this->rawCarrier('Credencial Exemplo B', $this->validCnpj(23, 3));
        foreach ([$dupA, $dupB] as $i => $dup) {
            CarrierCredential::create([
                'id' => Str::orderedUuid()->toString(),
                'company_id' => $this->adminCompanyId,
                'carrier_id' => $dup->id,
                'gateway' => 'braspress',
                'secrets' => ['usuario' => "u{$i}", 'senha' => 's'],
            ]);
        }

        $report = $consolidator->run();
        $consolidator->addConstraints();

        $this->assertSame(2, $report['merged']);
        $this->assertSame(1, $report['credentials_dropped']);
        $this->assertSame(1, DB::table('carrier_credentials')->where('carrier_id', $kept->id)->count());
    }

    public function test_fake_legacy_cnpj_does_not_merge_different_carriers(): void
    {
        $consolidator = new CarrierRegistryConsolidator;
        $consolidator->dropConstraints();

        // O backend antigo aceitava qualquer texto: duas empresas diferentes
        // com o mesmo CNPJ de mentira, mais lixo e um número com 13 dígitos.
        $patrus = $this->rawCarrier('Patrus Legado', '00.000.000/0000-00');
        $jamef = $this->rawCarrier('Jamef Legado', '00.000.000/0000-00');
        $na = $this->rawCarrier('Outra Legado', 'N/A');
        $typo = $this->rawCarrier('Digitada Legado', '11.222.333/0001-8');

        $report = $consolidator->run();
        $consolidator->addConstraints();

        $this->assertSame(0, $report['merged']);
        $this->assertCount(4, $report['invalid_cnpjs']);
        foreach ([$patrus, $jamef, $na, $typo] as $carrier) {
            $fresh = Carrier::find($carrier->id);
            $this->assertNotNull($fresh, 'nenhuma foi fundida');
            $this->assertSame('', $fresh->cnpj, 'CNPJ inválido sai da identidade');
        }
        $this->assertSame('00.000.000/0000-00', Carrier::find($patrus->id)->legacy_cnpj);
        $this->assertSame('N/A', Carrier::find($na->id)->legacy_cnpj);
    }

    public function test_valid_cnpj_wins_over_invalid_one_when_merging_by_name(): void
    {
        $consolidator = new CarrierRegistryConsolidator;
        $consolidator->dropConstraints();

        $old = $this->rawCarrier('Expresso Legado', 'N/A');
        $new = $this->rawCarrier('EXPRESSO LEGADO LTDA', $this->validCnpj(30));

        $consolidator->run();
        $consolidator->addConstraints();

        $this->assertNull(Carrier::find($old->id));
        $this->assertSame($this->validCnpj(30), Carrier::find($new->id)->cnpj);
    }

    public function test_consolidator_keeps_the_active_credential(): void
    {
        $consolidator = new CarrierRegistryConsolidator;
        $consolidator->dropConstraints();

        $kept = $this->rawCarrier('Ativa Exemplo', $this->validCnpj(31));
        $dup = $this->rawCarrier('Ativa Exemplo Filial', $this->validCnpj(31, 2));
        foreach ([[$kept, false], [$dup, true]] as [$carrier, $active]) {
            CarrierCredential::create([
                'id' => Str::orderedUuid()->toString(),
                'company_id' => $this->adminCompanyId,
                'carrier_id' => $carrier->id,
                'gateway' => 'braspress',
                'secrets' => ['usuario' => $active ? 'ativa' : 'inativa', 'senha' => 's'],
                'active' => $active,
            ]);
        }

        $consolidator->run();
        $consolidator->addConstraints();

        $credential = CarrierCredential::where('carrier_id', $kept->id)->firstOrFail();
        $this->assertTrue($credential->active, 'apagar a ativa pararia a integração');
        $this->assertSame('ativa', $credential->secrets['usuario']);
    }

    public function test_company_can_always_reactivate_a_carrier(): void
    {
        // A empresa A era a única usuária e inativou; a B passou a usar.
        $carrier = $this->createCarrier(['name' => 'Reativável']);
        $this->createFreightTable($carrier['id']);
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['status' => 'Inativa'], $this->authHeaders())->assertOk();

        $tenantB = $this->createTenant('b@interlinked.io');
        $this->createFreightTable($carrier['id'], token: $tenantB['token']);

        // B não fica presa: reativar é sempre permitido.
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['status' => 'Ativa'], $this->authHeaders($tenantB['token']))
            ->assertOk();
        // Mas A não inativa de novo agora que B usa.
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['status' => 'Inativa'], $this->authHeaders())
            ->assertStatus(409);
    }

    public function test_completing_cnpj_is_checked_against_receita(): void
    {
        $jadlog = Carrier::where('name', 'Jadlog')->firstOrFail();
        $jadlog->update(['cnpj' => '']);
        Http::fake(['brasilapi.com.br/*' => Http::response([
            'razao_social' => 'BRASPRESS TRANSPORTES URGENTES LTDA', 'nome_fantasia' => 'BRASPRESS',
            'municipio' => 'SAO PAULO', 'uf' => 'SP',
        ])]);

        // CNPJ de outra empresa: recusado, com o nome que a Receita conhece.
        $this->patchJson("/api/v1/carriers/{$jadlog->id}", ['cnpj' => $this->validCnpj(32)], $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonPath('data.receita.legal_name', 'Braspress Transportes Urgentes Ltda');
        $this->assertSame('', $jadlog->fresh()->cnpj);
    }

    public function test_completing_cnpj_when_receita_is_down_is_allowed(): void
    {
        $jadlog = Carrier::where('name', 'Jadlog')->firstOrFail();
        $jadlog->update(['cnpj' => '']);
        Http::fake(fn () => throw new ConnectionException('timeout'));

        $this->patchJson("/api/v1/carriers/{$jadlog->id}", ['cnpj' => $this->validCnpj(33)], $this->authHeaders())->assertOk();
        $this->assertSame($this->validCnpj(33), $jadlog->fresh()->cnpj);
    }

    public function test_cnpj_claim_is_conditional(): void
    {
        $jadlog = Carrier::where('name', 'Jadlog')->firstOrFail();
        $jadlog->update(['cnpj' => '']);
        $repository = app(CarrierRepository::class);

        $this->assertTrue($repository->claimCnpj($jadlog->id, $this->validCnpj(34)));
        // A segunda empresa completando ao mesmo tempo não sobrescreve.
        $this->assertFalse($repository->claimCnpj($jadlog->id, $this->validCnpj(35)));
        $this->assertSame($this->validCnpj(34), $jadlog->fresh()->cnpj);
    }

    public function test_wrong_cnpj_can_be_corrected_while_no_other_company_uses_it(): void
    {
        Http::fake(['brasilapi.com.br/*' => Http::response(null, 404)]);
        $carrier = $this->createCarrier(['name' => 'Corrigível', 'cnpj' => $this->validCnpj(36)]);

        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['cnpj' => $this->validCnpj(37)], $this->authHeaders())->assertOk();

        $tenantB = $this->createTenant('b@interlinked.io');
        $this->createFreightTable($carrier['id'], token: $tenantB['token']);
        $this->patchJson("/api/v1/carriers/{$carrier['id']}", ['cnpj' => $this->validCnpj(38)], $this->authHeaders())
            ->assertStatus(409)
            ->assertJsonPath('data.fields', ['cnpj']);
    }

    public function test_receita_name_containing_catalog_name_completes_instead_of_duplicating(): void
    {
        $braspress = Carrier::where('name', 'Braspress')->firstOrFail();
        $braspress->update(['cnpj' => '']);
        Http::fake(['brasilapi.com.br/*' => Http::response([
            'razao_social' => 'BRASPRESS TRANSPORTES URGENTES LTDA', 'nome_fantasia' => '',
            'municipio' => 'SAO PAULO', 'uf' => 'SP',
        ])]);

        $this->getJson('/api/v1/carriers/lookup?cnpj='.urlencode($this->validCnpj(39)), $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.incomplete.id', $braspress->id);

        // Criar com o nome da Receita esbarra no cadastro do catálogo.
        $this->postJson('/api/v1/carriers', [
            'name' => 'Braspress Transportes Urgentes Ltda', 'cnpj' => $this->validCnpj(39),
            'origin_city' => 'São Paulo', 'origin_state' => 'SP',
        ], $this->authHeaders())
            ->assertStatus(409)
            ->assertJsonPath('data.id', $braspress->id);
    }

    public function test_catalog_seeder_does_not_recreate_a_completed_carrier(): void
    {
        Carrier::where('name', 'Braspress')->update(['name' => 'Braspress Transportes Urgentes']);

        $this->seed(CarrierCatalogSeeder::class);

        $this->assertSame(0, Carrier::where('name', 'Braspress')->count());
    }

    public function test_database_refuses_deleting_a_carrier_in_use(): void
    {
        $carrier = $this->createCarrier();
        $this->createFreightTable($carrier['id']);

        // Mesmo passando por fora da checagem do controller (corrida), o banco
        // não apaga em cascata.
        $this->expectException(CarrierInUseException::class);
        app(CarrierRepository::class)->delete($carrier['id']);
    }

    public function test_cnpj_lookup_network_failure_is_unavailable_not_server_error(): void
    {
        Http::fake(fn () => throw new ConnectionException('timeout'));

        $this->getJson('/api/v1/carriers/lookup?cnpj='.urlencode($this->validCnpj(40)), $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.receita', null)
            ->assertJsonStructure(['message']);
    }

    public function test_registry_is_listed_in_alphabetical_order_ignoring_accents_and_case(): void
    {
        $this->createCarrier(['name' => 'Zeta Cargas']);
        $this->createCarrier(['name' => 'Ágil Transportes']);
        $this->createCarrier(['name' => 'beta Express']);

        $names = array_column($this->getJson('/api/v1/carriers', $this->authHeaders())->json('data'), 'name');
        $positions = array_flip($names);

        $this->assertLessThan($positions['beta Express'], $positions['Ágil Transportes']);
        $this->assertLessThan($positions['Zeta Cargas'], $positions['beta Express']);
    }

    private function rawCarrier(string $name, string $cnpj, ?string $contact = null): Carrier
    {
        return Carrier::create([
            'id' => Str::orderedUuid()->toString(),
            'name' => $name,
            'cnpj' => $cnpj,
            'origin_city' => 'São Paulo',
            'origin_uf' => 'SP',
            'contact_name' => $contact,
            'status' => 'Ativa',
        ]);
    }
}
