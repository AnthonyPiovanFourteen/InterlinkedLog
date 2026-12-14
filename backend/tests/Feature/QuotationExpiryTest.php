<?php

namespace Tests\Feature;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * A cotação vale até o fim do dia de valid_until (horário de Brasília) e
 * depois expira sozinha: some das válidas, aparece nas expiradas, no painel
 * e não aceita mais contratação.
 */
class QuotationExpiryTest extends ApiTestCase
{
    private function quotationValidUntil(string $date): array
    {
        $quotation = $this->createQuotation();
        DB::table('quotations')->where('id', $quotation['id'])->update(['valid_until' => $date]);

        return $quotation;
    }

    private function today(): Carbon
    {
        return now('America/Sao_Paulo')->startOfDay();
    }

    private function contract(array $quotation)
    {
        return $this->postJson('/api/v1/contracts', [
            'quotation_id' => $quotation['id'],
            'carrier_id' => $quotation['results'][0]['carrier_id'],
        ], $this->authHeaders());
    }

    public function test_quotation_past_its_date_is_expired_everywhere(): void
    {
        $expired = $this->quotationValidUntil($this->today()->subDay()->toDateString());

        $this->getJson('/api/v1/quotations/'.$expired['id'], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.status', 'EXPIRADA');

        $valid = collect($this->getJson('/api/v1/quotations?status=VALIDA', $this->authHeaders())->json('data'));
        $this->assertFalse($valid->contains('id', $expired['id']));

        $listed = collect($this->getJson('/api/v1/quotations?status=EXPIRADA', $this->authHeaders())->json('data'));
        $this->assertTrue($listed->contains('id', $expired['id']));

        $all = collect($this->getJson('/api/v1/quotations', $this->authHeaders())->json('data'));
        $this->assertSame('EXPIRADA', $all->firstWhere('id', $expired['id'])['status']);

        $this->getJson('/api/v1/reports/dashboard', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.quotations_by_status.EXPIRADA', 1);
    }

    public function test_expired_quotation_cannot_be_contracted(): void
    {
        $expired = $this->quotationValidUntil($this->today()->subDay()->toDateString());

        $this->contract($expired)
            ->assertStatus(422)
            ->assertJsonPath('message', 'Cotação não está mais válida');
        $this->assertDatabaseMissing('contracts', ['quotation_id' => $expired['id']]);
    }

    public function test_quotation_is_still_valid_on_its_last_day(): void
    {
        $lastDay = $this->quotationValidUntil($this->today()->toDateString());

        $this->getJson('/api/v1/quotations/'.$lastDay['id'], $this->authHeaders())
            ->assertJsonPath('data.status', 'VALIDA');
        $valid = collect($this->getJson('/api/v1/quotations?status=VALIDA', $this->authHeaders())->json('data'));
        $this->assertTrue($valid->contains('id', $lastDay['id']));

        $this->contract($lastDay)->assertStatus(201);
        $this->getJson('/api/v1/quotations/'.$lastDay['id'], $this->authHeaders())
            ->assertJsonPath('data.status', 'CONTRATADA');
    }

    public function test_validity_ends_at_midnight_in_brazil_not_utc(): void
    {
        // 01:30 UTC = 22:30 do dia anterior em Brasília: a cotação que vence
        // "hoje" em Brasília ainda vale, embora em UTC já seja o dia seguinte.
        $utc = Carbon::today('UTC')->setTime(1, 30);
        $this->travelTo($utc);
        $brazilToday = $utc->copy()->setTimezone('America/Sao_Paulo')->toDateString();

        $quotation = $this->quotationValidUntil($brazilToday);
        $this->getJson('/api/v1/quotations/'.$quotation['id'], $this->authHeaders())
            ->assertJsonPath('data.status', 'VALIDA');
        $this->contract($quotation)->assertStatus(201);
    }

    public function test_numbers_and_validity_of_a_new_quotation_use_the_brazil_date(): void
    {
        $utc = Carbon::today('UTC')->setTime(1, 30);
        $this->travelTo($utc);
        $brazil = $utc->copy()->setTimezone('America/Sao_Paulo');

        $quotation = $this->createQuotation();
        $this->assertSame($brazil->copy()->addDays(7)->toDateString(), substr($quotation['valid_until'], 0, 10));
        $this->assertStringStartsWith('COT-'.$brazil->format('Ymd').'-', $quotation['quote_number']);

        $document = $this->contract($quotation)->assertStatus(201)->json('data.document_number');
        $this->assertStringStartsWith('SC-'.$brazil->format('Ymd').'-', $document);
    }

    public function test_cancelled_and_contracted_quotations_keep_their_status_after_the_date(): void
    {
        $contracted = $this->createQuotation();
        $this->contract($contracted)->assertStatus(201);
        $cancelled = $this->createQuotation();
        $this->postJson('/api/v1/quotations/'.$cancelled['id'].'/cancel', [], $this->authHeaders())->assertOk();

        $yesterday = $this->today()->subDay()->toDateString();
        DB::table('quotations')->whereIn('id', [$contracted['id'], $cancelled['id']])->update(['valid_until' => $yesterday]);

        $this->getJson('/api/v1/quotations/'.$contracted['id'], $this->authHeaders())->assertJsonPath('data.status', 'CONTRATADA');
        $this->getJson('/api/v1/quotations/'.$cancelled['id'], $this->authHeaders())->assertJsonPath('data.status', 'CANCELADA');
    }
}
