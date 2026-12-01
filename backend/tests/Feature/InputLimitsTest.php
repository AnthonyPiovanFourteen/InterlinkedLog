<?php

namespace Tests\Feature;

use App\Models\Quotation;

/**
 * Entradas fora do que as colunas guardam. No PostgreSQL o INSERT é recusado
 * (SQLSTATE 22003) e a requisição virava erro 500; agora é 422 com a mensagem
 * do campo, ou o resultado impossível fica de fora.
 */
class InputLimitsTest extends ApiTestCase
{
    public function test_quotation_numbers_beyond_the_columns_are_validation_errors(): void
    {
        $base = [
            'nf_number' => 'LIM1', 'sender_cnpj' => '12.345.678/0001-99', 'receiver_cnpj' => '98.765.432/0001-88',
            'origin_cep' => '01000-000', 'destination_cep' => '86020-000',
            'weight' => 10, 'boxes' => 1, 'volume' => 0.1, 'cargo_value' => 100,
        ];
        $before = Quotation::count();

        foreach ([
            'weight' => 1000000,
            'cargo_value' => 1000000000,
            'boxes' => 3000000000,
            'volume' => 100000,
        ] as $field => $value) {
            $this->postJson('/api/v1/quotations', array_merge($base, [$field => $value]), $this->authHeaders())
                ->assertStatus(422)
                ->assertJsonValidationErrors([$field], 'errors');
        }

        // No limite, cota normalmente.
        $this->postJson('/api/v1/quotations', array_merge($base, ['weight' => 999999.99, 'cargo_value' => 99999999.99]), $this->authHeaders())
            ->assertCreated();
        $this->assertSame($before + 1, Quotation::count());
    }

    public function test_list_filters_must_be_text(): void
    {
        $this->getJson('/api/v1/quotations?search[]=x', $this->authHeaders())->assertStatus(422);
        $this->getJson('/api/v1/quotations?status[]=x', $this->authHeaders())->assertStatus(422);
        $this->getJson('/api/v1/quotations?search=000001', $this->authHeaders())->assertOk();
    }

    public function test_freight_table_numbers_beyond_the_columns_are_validation_errors(): void
    {
        $carrier = $this->createCarrier();

        foreach ([
            'weight_ranges' => [['start' => 0, 'end' => 1000000, 'value' => 10]],
            'fees' => [['type' => 'GRIS', 'percentage' => 150]],
        ] as $field => $value) {
            $this->postJson('/api/v1/freight-tables', [
                'name' => 'Tabela', 'carrier_id' => $carrier['id'], 'origin_city' => 'São Paulo',
                'validity_start' => '2026-01-01', 'validity_end' => '2026-12-31',
                'routes' => [['city' => 'Londrina', 'state' => 'PR', 'deadline' => 2]],
                'weight_ranges' => [['start' => 0, 'end' => 100, 'value' => 150]],
                $field => $value,
            ], $this->authHeaders())->assertStatus(422);
        }
    }

    public function test_absurd_table_does_not_break_the_quotation(): void
    {
        $carrier = $this->createCarrier(['name' => 'Transportadora Absurda']);
        $this->createFreightTable($carrier['id'], [
            'weight_ranges' => [['start' => 0, 'end' => 100, 'value' => 99999999]],
            'fees' => [['type' => 'Taxa', 'value' => 99999999]],
        ]);

        // Frete + taxa passam do que a coluna guarda: a opção fica de fora, as
        // outras transportadoras continuam.
        $quotation = $this->createQuotation(null, ['origin_cep' => '01000-000', 'destination_cep' => '86020-000']);

        $this->assertNotContains('Transportadora Absurda', array_column($quotation['results'], 'carrier_name'));
    }
}
