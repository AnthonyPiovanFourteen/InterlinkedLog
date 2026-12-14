<?php

namespace Tests\Feature;

use App\Models\AppNotification;
use App\Models\Contract;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Storage;

class TrackingNotificationFlowTest extends ApiTestCase
{
    private Contract $contract;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->contract = Contract::where('company_id', $this->adminCompanyId)->firstOrFail();
    }

    public function test_delivered_tracking_event_creates_notification_and_marks_read(): void
    {
        $this->postJson('/api/v1/tracking/'.$this->contract->id.'/events', [
            'title' => 'Entregue',
            'date' => now()->toDateString(),
            'time' => '10:30',
            'observation' => 'Recebido pelo destinatário',
        ], $this->authHeaders())->assertStatus(201);

        $this->assertDatabaseHas('contracts', [
            'id' => $this->contract->id,
            'status' => 'Entregue',
        ]);
        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'contract_id' => $this->contract->id,
            'type' => 'ENTREGA',
            'title' => 'Entrega concluída',
        ]);

        $notifications = $this->getJson('/api/v1/notifications', $this->authHeaders())
            ->assertOk()
            ->json('data');
        $this->assertCount(1, $notifications);
        $this->assertNull($notifications[0]['read_at']);

        $this->getJson('/api/v1/notifications/unread-count', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.count', 1);

        $this->patchJson('/api/v1/notifications/'.$notifications[0]['id'].'/read', [], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.id', $notifications[0]['id']);

        $this->getJson('/api/v1/notifications/unread-count', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.count', 0);
    }

    public function test_pod_upload_marks_delivered_creates_event_and_downloads(): void
    {
        $file = UploadedFile::fake()->create('comprovante.pdf', 20, 'application/pdf');

        $this->post('/api/v1/tracking/'.$this->contract->id.'/pod', [
            'file' => $file,
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.has_pod', true)
            ->assertJsonPath('data.pod_name', 'comprovante.pdf')
            ->assertJsonPath('data.status', 'Entregue');

        $this->assertDatabaseHas('contracts', [
            'id' => $this->contract->id,
            'status' => 'Entregue',
            'pod_name' => 'comprovante.pdf',
        ]);
        $this->assertDatabaseHas('tracking_events', [
            'contract_id' => $this->contract->id,
            'title' => 'Entregue',
            'observation' => 'Comprovante de entrega anexado',
        ]);
        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'contract_id' => $this->contract->id,
            'type' => 'POD',
        ]);

        $this->get('/api/v1/tracking/'.$this->contract->id.'/pod', $this->authHeaders())
            ->assertOk()
            ->assertDownload('comprovante.pdf');
    }

    public function test_pod_delivered_event_uses_brazil_wall_clock_at_night(): void
    {
        // 01:30 UTC = 22:30 do dia anterior em Brasília.
        $utc = Carbon::today('UTC')->setTime(1, 30);
        $this->travelTo($utc);

        $this->post('/api/v1/tracking/'.$this->contract->id.'/pod', [
            'file' => UploadedFile::fake()->create('comprovante.pdf', 20, 'application/pdf'),
        ], $this->authHeaders())->assertOk();

        $this->assertDatabaseHas('tracking_events', [
            'contract_id' => $this->contract->id,
            'title' => 'Entregue',
            'date' => $utc->copy()->subDay()->toDateString(),
            'time' => '22:30',
        ]);
    }

    public function test_invalid_pod_file_is_rejected(): void
    {
        $this->post('/api/v1/tracking/'.$this->contract->id.'/pod', [
            'file' => UploadedFile::fake()->create('script.exe', 1, 'application/octet-stream'),
        ], $this->authHeaders())->assertStatus(422);

        $this->assertDatabaseHas('contracts', [
            'id' => $this->contract->id,
            'pod_path' => null,
        ]);
    }

    public function test_delay_command_creates_one_notification_per_day(): void
    {
        $this->contract->forceFill([
            'created_at' => now()->subDays(10),
            'deadline' => 2,
            'status' => 'Em Trânsito',
        ])->save();

        $this->assertSame(0, Artisan::call('tracking:alerts'));
        $this->assertSame(1, AppNotification::where('company_id', $this->adminCompanyId)
            ->where('type', 'ATRASO')->count());

        Artisan::call('tracking:alerts');
        $this->assertSame(1, AppNotification::where('company_id', $this->adminCompanyId)
            ->where('type', 'ATRASO')->count());
    }

    public function test_notifications_are_tenant_scoped(): void
    {
        $this->postJson('/api/v1/tracking/'.$this->contract->id.'/events', [
            'title' => 'Entregue',
            'date' => now()->toDateString(),
            'time' => '10:30',
        ], $this->authHeaders())->assertStatus(201);

        $notification = AppNotification::where('company_id', $this->adminCompanyId)->firstOrFail();
        $tenantB = $this->createTenant('notificacao-b@interlinked.io');

        $this->getJson('/api/v1/notifications', $this->authHeaders($tenantB['token']))
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->patchJson('/api/v1/notifications/'.$notification->id.'/read', [], $this->authHeaders($tenantB['token']))
            ->assertStatus(404);
    }
}
