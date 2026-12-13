<?php

namespace Tests\Feature;

class FullQuotationTest extends ApiTestCase
{
    public function test_full_quotation_with_items_uses_cubage_weight_and_persists_metadata(): void
    {
        $carrier = $this->createCarrier(['name' => 'Transportadora Cubagem']);
        $this->createFreightTable($carrier['id'], [
            'weight_ranges' => [
                ['start' => 0, 'end' => 100, 'value' => 100],
                ['start' => 101, 'end' => 1000, 'value' => 500],
            ],
        ]);

        $collection = now()->addDays(3)->toDateString();
        $response = $this->postJson('/api/v1/quotations', [
            'nf_number' => '12345',
            'sender_cnpj' => '12.345.678/0001-99',
            'receiver_cnpj' => '98.765.432/0001-88',
            'origin_cep' => '01000-000',
            'destination_cep' => '86020-000',
            'collection_date' => $collection,
            'modal' => 'rod',
            'operation_type' => 'remessa',
            'freight_condition' => 'CIF',
            'origin_street' => 'Rua A',
            'origin_number' => '100',
            'origin_complement' => 'Sala 1',
            'origin_district' => 'Centro',
            'destination_street' => 'Rua B',
            'destination_number' => '200',
            'destination_complement' => 'Galpão 2',
            'destination_district' => 'Industrial',
            'items' => [[
                'description' => 'Caixa de papel',
                'product_code' => 'CX-1',
                'product_class' => 'Geral',
                'quantity' => 1,
                'unit_value' => 1000,
                'weight' => 10,
                'width' => 1,
                'height' => 1,
                'depth' => 1,
            ]],
        ], $this->authHeaders());

        $response->assertStatus(201);
        $data = $response->json('data');

        $this->assertMatchesRegularExpression('/^COT-\d{8}-[A-F0-9]{6}$/', $data['quote_number']);
        $this->assertEqualsWithDelta(10, $data['weight'], 0.01);
        $this->assertEqualsWithDelta(1, $data['volume'], 0.001);
        $this->assertEqualsWithDelta(1000, $data['cargo_value'], 0.01);
        $this->assertSame(1, $data['boxes']);
        $this->assertEqualsWithDelta(300, $data['cubage_weight'], 0.01);
        $this->assertEqualsWithDelta(300, $data['billable_weight'], 0.01);
        $this->assertSame($collection, $data['collection_date']);
        $this->assertSame('rod', $data['modal']);
        $this->assertSame('remessa', $data['operation_type']);
        $this->assertSame('CIF', $data['freight_condition']);
        $this->assertSame('Rua A', $data['origin_street']);
        $this->assertSame('Rua B', $data['destination_street']);
        $this->assertCount(1, $data['items']);
        $this->assertNotNull($data['items'][0]['id']);
        $this->assertEqualsWithDelta(300, $data['items'][0]['cubage_weight'], 0.01);

        $result = collect($data['results'])->firstWhere('carrier_id', $carrier['id']);
        $this->assertNotNull($result);
        // Peso cubado 300 kg cai na faixa 101–1000, não na faixa de 10 kg.
        $this->assertSame(500, $result['freight_value']);

        $this->assertDatabaseHas('quotations', [
            'id' => $data['id'],
            'company_id' => $this->adminCompanyId,
            'quote_number' => $data['quote_number'],
            'modal' => 'rod',
            'freight_condition' => 'CIF',
        ]);
        $this->assertDatabaseHas('quotation_items', [
            'quotation_id' => $data['id'],
            'description' => 'Caixa de papel',
            'product_code' => 'CX-1',
        ]);

        $this->getJson('/api/v1/quotations/'.$data['id'], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.quote_number', $data['quote_number'])
            ->assertJsonPath('data.items.0.description', 'Caixa de papel')
            ->assertJsonPath('data.origin_street', 'Rua A')
            ->assertJsonPath('data.destination_street', 'Rua B');
    }

    public function test_legacy_flat_quotation_keeps_billable_weight_as_informed(): void
    {
        $quotation = $this->createQuotation();

        $this->assertEqualsWithDelta(45, $quotation['weight'], 0.01);
        $this->assertEqualsWithDelta(45, $quotation['billable_weight'], 0.01);
        $this->assertSame([], $quotation['items']);
        $this->assertMatchesRegularExpression('/^COT-\d{8}-[A-F0-9]{6}$/', $quotation['quote_number']);
    }

    public function test_items_require_description_and_quantity(): void
    {
        $this->postJson('/api/v1/quotations', [
            'nf_number' => '12345',
            'sender_cnpj' => '12.345.678/0001-99',
            'receiver_cnpj' => '98.765.432/0001-88',
            'origin_cep' => '01000-000',
            'destination_cep' => '86020-000',
            'items' => [[
                'unit_value' => 100,
                'weight' => 1,
            ]],
        ], $this->authHeaders())->assertStatus(422)->assertJsonValidationErrors([
            'items.0.description',
            'items.0.quantity',
        ]);
    }

    public function test_contract_preserves_quotation_items_and_addresses(): void
    {
        $carrier = $this->createCarrier(['name' => 'Transportadora Contrato']);
        $this->createFreightTable($carrier['id']);

        $quotation = $this->postJson('/api/v1/quotations', [
            'nf_number' => '12345',
            'sender_cnpj' => '12.345.678/0001-99',
            'receiver_cnpj' => '98.765.432/0001-88',
            'origin_cep' => '01000-000',
            'destination_cep' => '86020-000',
            'origin_street' => 'Rua A',
            'origin_number' => '100',
            'destination_street' => 'Rua B',
            'destination_number' => '200',
            'items' => [[
                'description' => 'Caixa',
                'quantity' => 2,
                'unit_value' => 50,
                'weight' => 5,
            ]],
        ], $this->authHeaders())->assertStatus(201)->json('data');

        $this->postJson('/api/v1/contracts', [
            'quotation_id' => $quotation['id'],
            'carrier_id' => $carrier['id'],
        ], $this->authHeaders())->assertStatus(201);

        $this->getJson('/api/v1/quotations/'.$quotation['id'], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.status', 'CONTRATADA')
            ->assertJsonPath('data.origin_street', 'Rua A')
            ->assertJsonPath('data.destination_street', 'Rua B')
            ->assertJsonPath('data.items.0.description', 'Caixa');
    }

    public function test_quote_number_is_unique_per_company(): void
    {
        $first = $this->createQuotation();
        $second = $this->createQuotation(null, ['nf_number' => '000101']);

        $this->assertNotSame($first['quote_number'], $second['quote_number']);
    }
}
