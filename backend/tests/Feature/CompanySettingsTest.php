<?php

namespace Tests\Feature;

class CompanySettingsTest extends ApiTestCase
{
    public function test_default_quotation_validity_is_seven_days(): void
    {
        $this->getJson('/api/v1/company/settings', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.quotation_validity_days', 7);
    }

    public function test_admin_changes_validity_and_new_quotation_uses_it(): void
    {
        $this->putJson('/api/v1/company/settings', [
            'quotation_validity_days' => 3,
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.quotation_validity_days', 3);

        $quotation = $this->createQuotation();

        // Validade conta a partir do dia de Brasília, não do dia em UTC.
        $this->assertSame(now('America/Sao_Paulo')->addDays(3)->format('Y-m-d'), $quotation['valid_until']);
    }

    public function test_invalid_validity_is_rejected(): void
    {
        foreach ([0, 91] as $days) {
            $this->putJson('/api/v1/company/settings', [
                'quotation_validity_days' => $days,
            ], $this->authHeaders())
                ->assertStatus(422)
                ->assertJsonValidationErrors('quotation_validity_days');
        }
    }

    public function test_non_admin_cannot_change_company_settings(): void
    {
        $user = $this->createTenantUser('comercial@interlinked.io');

        $this->putJson('/api/v1/company/settings', [
            'quotation_validity_days' => 15,
        ], $this->authHeaders($user['token']))
            ->assertStatus(403);
    }
}
