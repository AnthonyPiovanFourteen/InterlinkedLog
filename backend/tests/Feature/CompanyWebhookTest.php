<?php

namespace Tests\Feature;

use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/**
 * Integração sistêmica (média empresa): contratação e rastreio chegam ao
 * sistema dela por webhook assinado, qualquer que seja o caminho que os criou.
 */
class CompanyWebhookTest extends ApiTestCase
{
    private const URL = 'https://erp.exemplo.com.br/interlinkedlog';

    private string $secret;

    protected function setUp(): void
    {
        parent::setUp();
        $this->fakeDns();

        $this->secret = $this->putJson('/api/v1/support/settings', [
            'webhook_url' => self::URL,
        ], $this->authHeaders())->assertOk()->json('data.webhook.secret');
    }

    private function contract(): array
    {
        $quotation = $this->createQuotation();

        return $this->postJson('/api/v1/contracts', [
            'quotation_id' => $quotation['id'],
            'carrier_id' => $quotation['results'][0]['carrier_id'],
        ], $this->authHeaders())->assertCreated()->json('data');
    }

    private function signedCorrectly(Request $request): bool
    {
        return hash_equals(
            'sha256='.hash_hmac('sha256', $request->body(), $this->secret),
            $request->header('X-InterlinkedLog-Signature')[0] ?? ''
        );
    }

    public function test_contract_creation_is_pushed_to_the_company_system(): void
    {
        Http::fake(['erp.exemplo.com.br/*' => Http::response(['ok' => true])]);

        $contract = $this->contract();

        Http::assertSent(fn (Request $r) => $r->url() === self::URL
            && $r->header('X-InterlinkedLog-Event')[0] === 'contrato.criado'
            && $r['dados']['documento'] === $contract['document_number']
            && $this->signedCorrectly($r));
        // O evento de "Coleta Agendada" da contratação também vai.
        Http::assertSent(fn (Request $r) => $r->header('X-InterlinkedLog-Event')[0] === 'rastreio.atualizado'
            && $r['dados']['evento']['titulo'] === 'Coleta Agendada');
    }

    public function test_manual_tracking_event_is_pushed(): void
    {
        Http::fake(['erp.exemplo.com.br/*' => Http::response(['ok' => true])]);
        $contract = $this->contract();

        $this->postJson("/api/v1/tracking/{$contract['id']}/events", [
            'title' => 'Coletado',
            'date' => now()->format('Y-m-d'),
            'time' => '10:00',
            'observation' => 'Motorista na doca 3',
        ], $this->authHeaders())->assertCreated();

        Http::assertSent(fn (Request $r) => $r->header('X-InterlinkedLog-Event')[0] === 'rastreio.atualizado'
            && $r['dados']['evento']['titulo'] === 'Coletado'
            && $r['dados']['contrato']['id'] === $contract['id']
            && $this->signedCorrectly($r));
    }

    public function test_company_without_webhook_sends_nothing(): void
    {
        $this->putJson('/api/v1/support/settings', ['webhook_url' => null], $this->authHeaders())->assertOk();
        Http::fake();

        $this->contract();

        Http::assertNothingSent();
    }

    public function test_failing_company_system_does_not_break_the_contract(): void
    {
        Http::fake(['erp.exemplo.com.br/*' => Http::response('erro', 500)]);

        $this->contract();

        Http::assertSent(fn (Request $r) => $r->url() === self::URL);
    }

    public function test_ping_lets_the_company_check_its_endpoint(): void
    {
        Http::fake(['erp.exemplo.com.br/*' => Http::response('', 204)]);

        $this->postJson('/api/v1/support/settings/webhook-test', [], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.ok', true)
            ->assertJsonPath('data.status', 204);

        Http::assertSent(fn (Request $r) => $r->header('X-InterlinkedLog-Event')[0] === 'ping' && $this->signedCorrectly($r));
    }
}
