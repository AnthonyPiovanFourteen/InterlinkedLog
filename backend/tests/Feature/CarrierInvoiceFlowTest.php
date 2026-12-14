<?php

namespace Tests\Feature;

use App\Models\Contract;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

class CarrierInvoiceFlowTest extends ApiTestCase
{
    private Contract $contract;

    protected function setUp(): void
    {
        parent::setUp();

        $this->contract = Contract::where('company_id', $this->adminCompanyId)->firstOrFail();
        $this->contract->update([
            'pod_path' => 'pods/teste.pdf',
            'pod_name' => 'teste.pdf',
            'pod_uploaded_at' => now(),
        ]);
    }

    /** @param array<string, mixed> $overrides */
    private function payload(array $overrides = []): array
    {
        $value = round((float) $this->contract->final_value, 2);

        return array_merge([
            'carrier_id' => $this->contract->carrier_id,
            'invoice_number' => 'FAT-'.substr(uniqid(), -8),
            'series' => '1',
            'issued_at' => '2026-12-01',
            'due_date' => '2026-12-15',
            'original_due_date' => '2026-12-15',
            'payment_method' => 'BOLETO',
            'notes' => 'Fatura de teste',
            'items' => [[
                'contract_id' => $this->contract->id,
                'charged_value' => $value,
                'approved_value' => $value,
                'cte_number' => 'CTE-123',
            ]],
        ], $overrides);
    }

    private function createInvoice(array $overrides = []): array
    {
        return $this->postJson('/api/v1/carrier-invoices', $this->payload($overrides), $this->authHeaders())
            ->assertStatus(201)
            ->json('data');
    }

    public function test_create_invoice_links_contract_and_calculates_totals(): void
    {
        $value = round((float) $this->contract->final_value, 2);
        $invoice = $this->createInvoice();

        $this->assertSame('RECEBIDA', $invoice['status']);
        $this->assertEqualsWithDelta($value, $invoice['charged_total'], 0.01);
        $this->assertEqualsWithDelta($value, $invoice['approved_total'], 0.01);
        $this->assertEqualsWithDelta($value, $invoice['calculated_total'], 0.01);
        $this->assertEqualsWithDelta(0.0, $invoice['paid_total'], 0.01);
        $this->assertEqualsWithDelta($value, $invoice['remaining_total'], 0.01);
        $this->assertEqualsWithDelta(0.0, $invoice['divergence_total'], 0.01);
        $this->assertCount(1, $invoice['items']);
        $this->assertSame($this->contract->nf_number, $invoice['items'][0]['nf_number']);
        $this->assertSame('CTE-123', $invoice['items'][0]['cte_number']);
        $this->assertTrue($invoice['items'][0]['contract_has_pod']);

        $this->assertDatabaseHas('carrier_invoices', [
            'id' => $invoice['id'],
            'company_id' => $this->adminCompanyId,
            'carrier_id' => $this->contract->carrier_id,
            'status' => 'RECEBIDA',
        ]);
        $this->assertDatabaseHas('carrier_invoice_items', [
            'carrier_invoice_id' => $invoice['id'],
            'contract_id' => $this->contract->id,
        ]);
    }

    public function test_payment_is_blocked_without_pod(): void
    {
        $invoice = $this->createInvoice();

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/approve', [], $this->authHeaders())
            ->assertOk();

        $this->contract->update([
            'pod_path' => null,
            'pod_name' => null,
            'pod_uploaded_at' => null,
        ]);

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/pay', [
            'amount' => $invoice['approved_total'],
            'paid_at' => '2026-12-10',
            'method' => 'PIX',
        ], $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonPath('message', 'Pagamento bloqueado: contrato sem comprovante de entrega (POD) para a NF '.$this->contract->nf_number.'.');
    }

    public function test_approve_and_pay_invoice_until_paid(): void
    {
        $invoice = $this->createInvoice();

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/approve', [], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.status', 'APROVADA');

        $approved = (float) $invoice['approved_total'];
        $half = round($approved / 2, 2);
        $rest = round($approved - $half, 2);

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/pay', [
            'amount' => $half,
            'paid_at' => '2026-12-10',
            'method' => 'PIX',
            'reference' => 'PIX-1',
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.status', 'APROVADA')
            ->assertJsonPath('data.paid_total', $half)
            ->assertJsonPath('data.remaining_total', $rest);

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/pay', [
            'amount' => $rest,
            'paid_at' => '2026-12-11',
            'method' => 'PIX',
            'reference' => 'PIX-2',
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.status', 'PAGA')
            ->assertJsonPath('data.paid_total', $approved)
            ->assertJsonPath('data.remaining_total', 0);

        $this->assertDatabaseCount('carrier_invoice_payments', 2);
        $this->assertDatabaseHas('carrier_invoices', [
            'id' => $invoice['id'],
            'status' => 'PAGA',
        ]);
    }

    public function test_cannot_pay_before_approval(): void
    {
        $invoice = $this->createInvoice();

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/pay', [
            'amount' => 10,
            'paid_at' => '2026-12-10',
            'method' => 'PIX',
        ], $this->authHeaders())->assertStatus(422);
    }

    public function test_cannot_overpay_approved_value(): void
    {
        $invoice = $this->createInvoice();
        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/approve', [], $this->authHeaders())
            ->assertOk();

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/pay', [
            'amount' => (float) $invoice['approved_total'] + 1,
            'paid_at' => '2026-12-10',
            'method' => 'PIX',
        ], $this->authHeaders())->assertStatus(422);
    }

    public function test_dispute_and_cancel_invoice(): void
    {
        $invoice = $this->createInvoice();

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/dispute', [
            'reason' => 'Valor divergente do contrato',
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.status', 'CONTESTADA')
            ->assertJsonPath('data.status_reason', 'Valor divergente do contrato');

        $this->postJson('/api/v1/carrier-invoices/'.$invoice['id'].'/cancel', [
            'reason' => 'Fatura emitida em duplicidade',
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.status', 'CANCELADA');
    }

    public function test_duplicate_invoice_number_is_rejected(): void
    {
        $payload = $this->payload();
        $this->postJson('/api/v1/carrier-invoices', $payload, $this->authHeaders())->assertStatus(201);

        $this->postJson('/api/v1/carrier-invoices', $payload, $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonPath('message', 'Já existe uma fatura com este número e série para a transportadora');
    }

    public function test_contract_from_another_tenant_is_rejected(): void
    {
        $tenantB = $this->createTenant('fatura-b@interlinked.io');
        $carrierB = $this->createCarrier([], $tenantB['token']);
        $this->createFreightTable($carrierB['id'], token: $tenantB['token']);
        $quotationB = $this->createQuotation($tenantB['token']);
        $contractB = $this->postJson('/api/v1/contracts', [
            'quotation_id' => $quotationB['id'],
            'carrier_id' => $quotationB['results'][0]['carrier_id'],
        ], $this->authHeaders($tenantB['token']))->assertStatus(201)->json('data');

        $this->postJson('/api/v1/carrier-invoices', $this->payload([
            'carrier_id' => $contractB['carrier_id'],
            'items' => [[
                'contract_id' => $contractB['id'],
                'charged_value' => $contractB['final_value'],
                'approved_value' => $contractB['final_value'],
            ]],
        ]), $this->authHeaders())->assertStatus(422);
    }

    public function test_non_admin_cannot_access_invoices(): void
    {
        $user = $this->createTenantUser('fatura-user@interlinked.io');

        $this->getJson('/api/v1/carrier-invoices', $this->authHeaders($user['token']))
            ->assertStatus(403);
        $this->postJson('/api/v1/carrier-invoices', $this->payload(), $this->authHeaders($user['token']))
            ->assertStatus(403);
    }

    public function test_tenant_cannot_see_another_tenant_invoice(): void
    {
        $invoice = $this->createInvoice();
        $tenantB = $this->createTenant('fatura-tenant-b@interlinked.io');

        $this->getJson('/api/v1/carrier-invoices', $this->authHeaders($tenantB['token']))
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->getJson('/api/v1/carrier-invoices/'.$invoice['id'], $this->authHeaders($tenantB['token']))
            ->assertStatus(404);
    }

    public function test_summary_and_filters(): void
    {
        $invoice = $this->createInvoice([
            'issued_at' => now()->subDays(10)->toDateString(),
            'due_date' => now()->subDays(2)->toDateString(),
            'original_due_date' => now()->subDays(2)->toDateString(),
        ]);

        $summary = $this->getJson('/api/v1/carrier-invoices/summary', $this->authHeaders())
            ->assertOk()
            ->json('data');

        $this->assertGreaterThanOrEqual(1, $summary['open_count']);
        $this->assertGreaterThanOrEqual(1, $summary['overdue_count']);
        $this->assertSame(1, $summary['overdue_count']);

        $this->getJson('/api/v1/carrier-invoices?status=RECEBIDA', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.0.id', $invoice['id']);

        $this->getJson('/api/v1/carrier-invoices?status=PAGA', $this->authHeaders())
            ->assertOk()
            ->assertJsonCount(0, 'data');
    }

    public function test_attachment_upload_and_download(): void
    {
        Storage::fake('local');

        $invoice = $this->createInvoice();
        $file = UploadedFile::fake()->create('fatura.pdf', 20, 'application/pdf');

        $this->post('/api/v1/carrier-invoices/'.$invoice['id'].'/attachment', [
            'file' => $file,
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.has_attachment', true)
            ->assertJsonPath('data.attachment_name', 'fatura.pdf');

        Storage::disk('local')->assertExists('carrier-invoices/'.$this->adminCompanyId.'/'.$invoice['id'].'.pdf');

        $this->get('/api/v1/carrier-invoices/'.$invoice['id'].'/attachment', $this->authHeaders())
            ->assertOk()
            ->assertDownload('fatura.pdf');
    }
}
