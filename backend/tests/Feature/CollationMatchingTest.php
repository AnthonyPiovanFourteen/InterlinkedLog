<?php

namespace Tests\Feature;

use App\Domain\Entities\Quotation as QuotationEntity;
use App\Domain\Repositories\FreightTableRepository;
use App\Domain\Services\QuotationEngineService;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class CollationMatchingTest extends ApiTestCase
{
    private function buildQuotation(string $destinationCity): QuotationEntity
    {
        $userId = User::where('email', 'admin@interlinked.io')->first()->id;

        return new QuotationEntity(
            id: Str::orderedUuid()->toString(),
            companyId: $this->adminCompanyId,
            userId: $userId,
            nfNumber: '000900',
            senderCnpj: '12.345.678/0001-99',
            receiverCnpj: '98.765.432/0001-88',
            originCep: '01000-000',
            destinationCep: '17500-000',
            originCity: 'São Paulo',
            destinationCity: $destinationCity,
            destinationState: 'SP',
            weight: 45,
            boxes: 10,
            volume: 0.15,
            cargoValue: 5000,
            status: QuotationEntity::STATUS_VALID,
            results: [],
            validUntil: now()->addDays(7)->format('Y-m-d'),
        );
    }

    private function resultForCarrier(array $results, string $carrierId): ?array
    {
        return collect($results)->first(fn ($r) => $r['carrier_id'] === $carrierId);
    }

    public function test_exact_accented_city_matches_in_any_database(): void
    {
        $carrier = $this->createCarrier(['name' => 'Transportadora Acentuada']);
        $this->createFreightTable($carrier['id'], [
            'routes' => [['city' => 'Marília', 'state' => 'SP', 'deadline' => 2]],
        ]);

        $results = app(QuotationEngineService::class)->process($this->buildQuotation('Marília'));

        $this->assertNotNull($this->resultForCarrier($results, $carrier['id']));
    }

    public function test_city_without_accent_matching_documents_collation_decision(): void
    {
        $carrier = $this->createCarrier(['name' => 'Transportadora Acentuada']);
        $this->createFreightTable($carrier['id'], [
            'routes' => [['city' => 'Marília', 'state' => 'SP', 'deadline' => 2]],
        ]);

        $results = app(QuotationEngineService::class)->process($this->buildQuotation('Marilia'));

        // A camada SQL ignora acento (unaccent no PostgreSQL, collation no
        // MySQL), MAS o QuotationEngine ainda valida a rota em PHP com
        // strtolower, que não remove acentos. O resultado final do motor é o
        // mesmo em qualquer banco: 'Marilia' NÃO casa com a rota 'Marília'.
        $this->assertNull(
            $this->resultForCarrier($results, $carrier['id']),
            'O motor de cotação não casa cidade sem acento com rota acentuada em nenhum banco (checagem PHP com strtolower)',
        );
    }

    public function test_repository_route_matching_ignores_accent_on_server_databases(): void
    {
        $carrier = $this->createCarrier(['name' => 'Transportadora Acentuada']);
        $this->createFreightTable($carrier['id'], [
            'routes' => [['city' => 'Marília', 'state' => 'SP', 'deadline' => 2]],
        ]);

        $table = app(FreightTableRepository::class)->findActiveByCarrierAndRoute(
            $this->adminCompanyId,
            $carrier['id'],
            'São Paulo',
            'Marilia',
            'SP',
        );

        if (in_array(DB::connection()->getDriverName(), ['pgsql', 'mysql'], true)) {
            // DECISÃO (Fase 2), mantida na troca para PostgreSQL: a camada SQL
            // DEVE casar 'Marilia' com a rota 'Marília' — lá pela função
            // immutable_unaccent, aqui no MySQL pela collation.
            $this->assertNotNull(
                $table,
                'A camada SQL deve casar a cidade sem acento',
            );
        } else {
            // SQLite (legado): LIKE é case-insensitive apenas para ASCII.
            $this->assertNull(
                $table,
                'No SQLite, o LIKE não casa a cidade sem acento com a rota acentuada',
            );
        }
    }
}
