<?php

namespace Tests\Feature;

use App\Models\Contract;
use App\Models\TrackingEvent;

class TrackingWebhookTest extends ApiTestCase
{
    private Contract $contract;

    protected function setUp(): void
    {
        parent::setUp();
        $this->contract = Contract::where('company_id', $this->adminCompanyId)->firstOrFail();
    }

    /** @return array{token:string,url:string} */
    private function generateToken(): array
    {
        return $this->postJson('/api/v1/tracking/webhook-token', [], $this->authHeaders())
            ->assertStatus(201)
            ->json('data');
    }

    /** @param array<string, mixed> $overrides */
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'contract_id' => $this->contract->id,
            'events' => [[
                'title' => 'Entregue',
                'date' => now()->toDateString(),
                'time' => '10:30',
                'observation' => 'Recebido do webhook',
                'external_id' => 'evt-1',
            ]],
        ], $overrides);
    }

    public function test_generate_token_returns_plain_once_and_stores_hash(): void
    {
        $data = $this->generateToken();

        $this->assertSame(64, strlen($data['token']));
        $this->assertStringEndsWith('/api/v1/tracking/webhook', $data['url']);
        $this->assertDatabaseHas('tracking_webhook_tokens', [
            'company_id' => $this->adminCompanyId,
            'token_hash' => hash('sha256', $data['token']),
        ]);
        $this->assertDatabaseMissing('tracking_webhook_tokens', [
            'token_hash' => $data['token'],
        ]);
    }

    public function test_webhook_creates_event_updates_status_and_notifies(): void
    {
        $token = $this->generateToken()['token'];

        $this->postJson('/api/v1/tracking/webhook', $this->payload(), [
            'X-Webhook-Token' => $token,
        ])->assertOk()
            ->assertJsonPath('data.accepted', 1)
            ->assertJsonPath('data.contract_id', $this->contract->id)
            ->assertJsonPath('data.status', 'Entregue');

        $this->assertDatabaseHas('tracking_events', [
            'contract_id' => $this->contract->id,
            'external_id' => 'evt-1',
            'origin' => 'api',
        ]);
        $this->assertDatabaseHas('contracts', [
            'id' => $this->contract->id,
            'status' => 'Entregue',
        ]);
        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'contract_id' => $this->contract->id,
            'type' => 'ENTREGA',
        ]);
        $this->assertDatabaseMissing('tracking_webhook_tokens', [
            'last_used_at' => null,
        ]);
    }

    public function test_webhook_is_idempotent_by_external_id(): void
    {
        $token = $this->generateToken()['token'];
        $payload = $this->payload();

        $this->postJson('/api/v1/tracking/webhook', $payload, ['X-Webhook-Token' => $token])
            ->assertOk()
            ->assertJsonPath('data.accepted', 1);

        $firstId = TrackingEvent::where('contract_id', $this->contract->id)
            ->where('external_id', 'evt-1')
            ->value('id');

        $this->postJson('/api/v1/tracking/webhook', $payload, ['X-Webhook-Token' => $token])
            ->assertOk()
            ->assertJsonPath('data.accepted', 0);

        $events = TrackingEvent::where('contract_id', $this->contract->id)
            ->where('external_id', 'evt-1')
            ->get();

        $this->assertCount(1, $events);
        $this->assertSame($firstId, $events->first()->id, 'o reenvio não pode trocar o id do evento');
    }

    public function test_late_event_does_not_regress_status(): void
    {
        $token = $this->generateToken()['token'];
        $this->contract->update(['status' => 'Entregue']);

        $this->postJson('/api/v1/tracking/webhook', $this->payload([
            'events' => [[
                'title' => 'Coletado',
                'date' => now()->subDay()->toDateString(),
                'time' => '08:00',
                'external_id' => 'evt-old',
            ]],
        ]), ['X-Webhook-Token' => $token])
            ->assertOk()
            ->assertJsonPath('data.status', 'Entregue');

        $this->assertDatabaseHas('contracts', [
            'id' => $this->contract->id,
            'status' => 'Entregue',
        ]);
        $this->assertDatabaseHas('tracking_events', ['external_id' => 'evt-old']);
    }

    public function test_cancelled_contract_keeps_status(): void
    {
        $token = $this->generateToken()['token'];
        $this->contract->update(['status' => 'Cancelado']);

        $this->postJson('/api/v1/tracking/webhook', $this->payload(), ['X-Webhook-Token' => $token])
            ->assertOk()
            ->assertJsonPath('data.status', 'Cancelado');

        $this->assertDatabaseHas('contracts', [
            'id' => $this->contract->id,
            'status' => 'Cancelado',
        ]);
    }

    public function test_invalid_token_is_rejected(): void
    {
        $this->postJson('/api/v1/tracking/webhook', $this->payload(), [
            'X-Webhook-Token' => str_repeat('a', 64),
        ])->assertStatus(401);
    }

    public function test_payload_requires_events_and_identifier(): void
    {
        $token = $this->generateToken()['token'];

        $this->postJson('/api/v1/tracking/webhook', [
            'events' => [],
        ], ['X-Webhook-Token' => $token])->assertStatus(422);

        $this->postJson('/api/v1/tracking/webhook', [
            'events' => [[
                'title' => 'Entregue',
                'date' => now()->toDateString(),
                'time' => '10:30',
                'external_id' => 'evt-2',
            ]],
        ], ['X-Webhook-Token' => $token])->assertStatus(422);
    }

    public function test_unknown_contract_returns_404(): void
    {
        $token = $this->generateToken()['token'];

        $this->postJson('/api/v1/tracking/webhook', $this->payload([
            'contract_id' => '00000000-0000-0000-0000-000000000000',
        ]), ['X-Webhook-Token' => $token])->assertStatus(404);
    }

    public function test_regenerating_token_invalidates_previous_one(): void
    {
        $first = $this->generateToken()['token'];
        $second = $this->generateToken()['token'];

        $this->assertNotSame($first, $second);
        $this->postJson('/api/v1/tracking/webhook', $this->payload(), ['X-Webhook-Token' => $first])
            ->assertStatus(401);
        $this->postJson('/api/v1/tracking/webhook', $this->payload(), ['X-Webhook-Token' => $second])
            ->assertOk();
    }

    public function test_non_admin_cannot_generate_token(): void
    {
        $user = $this->createTenantUser('webhook-user@interlinked.io');

        $this->postJson('/api/v1/tracking/webhook-token', [], $this->authHeaders($user['token']))
            ->assertStatus(403);
    }
}
