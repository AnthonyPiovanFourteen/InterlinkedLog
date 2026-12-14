<?php

namespace Tests\Feature;

use App\Domain\Entities\Contract as ContractEntity;
use App\Models\Contract;
use App\Models\TrackingEvent;
use Illuminate\Http\UploadedFile;

class TrackingCsvImportTest extends ApiTestCase
{
    private Contract $contract;

    protected function setUp(): void
    {
        parent::setUp();
        $this->contract = Contract::where('company_id', $this->adminCompanyId)->firstOrFail();
        $this->contract->update([
            'status' => ContractEntity::STATUS_COLLECTED,
            'tracking_mode' => ContractEntity::TRACKING_MANUAL,
            'tracking_gateway' => null,
        ]);
    }

    private function csv(?string $body = null): UploadedFile
    {
        $body ??= "nf_number,title,date,time,observation,external_id\n"
            ."{$this->contract->nf_number},Coletado,13/12/2026,08:00,Coleta ok,csv-1\n"
            ."{$this->contract->nf_number},Entregue,13/12/2026,10:30,Recebido,csv-2\n";

        return UploadedFile::fake()->createWithContent('tracking.csv', $body);
    }

    public function test_admin_imports_csv_updates_status_and_notifies(): void
    {
        $this->post('/api/v1/tracking/import', ['file' => $this->csv()], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.imported', 2)
            ->assertJsonPath('data.skipped', 0)
            ->assertJsonCount(0, 'data.errors');

        $this->assertDatabaseHas('tracking_events', [
            'contract_id' => $this->contract->id,
            'external_id' => 'csv-1',
            'origin' => 'manual',
        ]);
        $this->assertDatabaseHas('tracking_events', [
            'contract_id' => $this->contract->id,
            'external_id' => 'csv-2',
            'title' => 'Entregue',
        ]);
        $this->assertDatabaseHas('contracts', [
            'id' => $this->contract->id,
            'status' => ContractEntity::STATUS_DELIVERED,
        ]);
        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'contract_id' => $this->contract->id,
            'type' => 'ENTREGA',
        ]);
    }

    public function test_reimport_is_idempotent_by_external_id(): void
    {
        $this->post('/api/v1/tracking/import', ['file' => $this->csv()], $this->authHeaders())->assertOk();

        $this->post('/api/v1/tracking/import', ['file' => $this->csv()], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.imported', 0)
            ->assertJsonPath('data.skipped', 2);

        $this->assertSame(2, TrackingEvent::where('contract_id', $this->contract->id)
            ->whereIn('external_id', ['csv-1', 'csv-2'])->count());
    }

    public function test_errors_are_reported_and_valid_rows_still_import(): void
    {
        $csv = "nf_number,title,date,time\n"
            ."{$this->contract->nf_number},Em Trânsito,2026-12-13,09:00\n"
            ."NF-INEXISTENTE,Entregue,2026-12-13,10:00\n";

        $this->post('/api/v1/tracking/import', ['file' => UploadedFile::fake()->createWithContent('tracking.csv', $csv)], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.imported', 1)
            ->assertJsonPath('data.skipped', 0)
            ->assertJsonPath('data.errors.0.line', 3);

        $this->assertDatabaseHas('tracking_events', [
            'contract_id' => $this->contract->id,
            'title' => 'Em Trânsito',
        ]);
    }

    public function test_automatic_contract_is_rejected(): void
    {
        $this->contract->update([
            'tracking_mode' => ContractEntity::TRACKING_AUTO,
            'tracking_gateway' => 'jadlog',
        ]);

        $this->post('/api/v1/tracking/import', ['file' => $this->csv()], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.imported', 0)
            ->assertJsonCount(2, 'data.errors');
    }

    public function test_non_admin_cannot_import(): void
    {
        $user = $this->createTenantUser('operador-csv@interlinked.io');

        $this->post('/api/v1/tracking/import', ['file' => $this->csv()], $this->authHeaders($user['token']))
            ->assertStatus(403);
    }

    public function test_semicolon_delimiter_is_accepted(): void
    {
        $csv = "nf_number;title;date;time;external_id\n"
            ."{$this->contract->nf_number};Saiu para Entrega;2026-12-13;11:00;csv-semi\n";

        $this->post('/api/v1/tracking/import', ['file' => UploadedFile::fake()->createWithContent('tracking.csv', $csv)], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.imported', 1);

        $this->assertDatabaseHas('tracking_events', [
            'contract_id' => $this->contract->id,
            'external_id' => 'csv-semi',
        ]);
    }
}
