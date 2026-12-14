<?php

namespace Tests\Feature;

use App\Application\Services\CompanyNotifier;
use App\Domain\Entities\AppNotification;
use App\Mail\NotificationMail;
use Illuminate\Support\Facades\Mail;

class NotificationPreferencesTest extends ApiTestCase
{
    /**
     * @param  array<string, array<string, bool>>  $overrides
     * @return array<string, array{in_app: bool, email: bool}>
     */
    private function matrix(array $overrides = []): array
    {
        $base = [
            'RASTREIO' => ['in_app' => true, 'email' => true],
            'ENTREGA' => ['in_app' => true, 'email' => true],
            'ATRASO' => ['in_app' => true, 'email' => true],
            'POD' => ['in_app' => true, 'email' => true],
        ];

        return array_replace_recursive($base, $overrides);
    }

    private function saveSettings(array $overrides = []): void
    {
        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'alertas@empresa.com',
            'preferences' => $this->matrix($overrides),
        ], $this->authHeaders())->assertOk();
    }

    public function test_defaults_are_all_enabled_without_row(): void
    {
        $response = $this->getJson('/api/v1/notifications/settings', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.notification_email', null);

        foreach (['RASTREIO', 'ENTREGA', 'ATRASO', 'POD'] as $type) {
            $response->assertJsonPath("data.preferences.{$type}.in_app", true);
        }

        $response->assertJsonPath('data.preferences.RASTREIO.email', false)
            ->assertJsonPath('data.preferences.ENTREGA.email', true)
            ->assertJsonPath('data.preferences.ATRASO.email', true)
            ->assertJsonPath('data.preferences.POD.email', true);

        $this->assertDatabaseCount('notification_preferences', 0);
    }

    public function test_admin_updates_matrix_and_email(): void
    {
        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'alertas@empresa.com',
            'preferences' => $this->matrix([
                'RASTREIO' => ['in_app' => false],
                'ATRASO' => ['email' => false],
            ]),
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.preferences.RASTREIO.in_app', true)
            ->assertJsonPath('data.preferences.RASTREIO.email', true)
            ->assertJsonPath('data.preferences.ATRASO.email', false);

        $this->assertDatabaseHas('notification_preferences', [
            'company_id' => $this->adminCompanyId,
            'tracking_in_app' => true,
            'delay_email' => false,
            'delivery_in_app' => true,
        ]);

        $this->getJson('/api/v1/notifications/settings', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.preferences.RASTREIO.in_app', true)
            ->assertJsonPath('data.preferences.ATRASO.email', false);
    }

    public function test_invalid_preference_key_or_missing_channel_is_rejected(): void
    {
        $this->putJson('/api/v1/notifications/settings', [
            'preferences' => ['FOO' => ['in_app' => true, 'email' => true]],
        ], $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonValidationErrors('preferences');

        $this->putJson('/api/v1/notifications/settings', [
            'preferences' => ['ENTREGA' => ['in_app' => true]],
        ], $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonValidationErrors('preferences.ENTREGA.email');
    }

    public function test_non_admin_cannot_change_preferences(): void
    {
        $user = $this->createTenantUser('sem-preferencias@interlinked.io');

        $this->putJson('/api/v1/notifications/settings', [
            'preferences' => $this->matrix(['RASTREIO' => ['in_app' => false]]),
        ], $this->authHeaders($user['token']))
            ->assertStatus(403);

        $this->assertDatabaseCount('notification_preferences', 0);
    }

    public function test_in_app_is_always_on_even_with_email_enabled(): void
    {
        Mail::fake();
        $this->saveSettings(['ENTREGA' => ['in_app' => false, 'email' => true]]);

        $notification = app(CompanyNotifier::class)->notify(
            $this->adminCompanyId,
            AppNotification::TYPE_DELIVERY,
            'Entrega concluída',
            'NF 123 entregue.',
        );

        $this->assertNotNull($notification);
        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'type' => 'ENTREGA',
        ]);
        Mail::assertSent(NotificationMail::class);
    }

    public function test_email_disabled_skips_email_but_keeps_notification(): void
    {
        Mail::fake();
        $this->saveSettings(['ENTREGA' => ['email' => false]]);

        $notification = app(CompanyNotifier::class)->notify(
            $this->adminCompanyId,
            AppNotification::TYPE_DELIVERY,
            'Entrega concluída',
        );

        $this->assertNotNull($notification);
        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'type' => 'ENTREGA',
        ]);
        Mail::assertNothingSent();
    }

    public function test_in_app_stays_on_even_with_email_off(): void
    {
        Mail::fake();
        $this->saveSettings(['POD' => ['in_app' => false, 'email' => false]]);

        $notification = app(CompanyNotifier::class)->notify(
            $this->adminCompanyId,
            AppNotification::TYPE_POD,
            'Comprovante anexado',
        );

        $this->assertNotNull($notification);
        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'type' => 'POD',
        ]);
        Mail::assertNothingSent();
    }

    public function test_multiple_recipients_receive_the_email(): void
    {
        Mail::fake();

        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'operacao@empresa.com, financeiro@empresa.com',
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.notification_email', 'operacao@empresa.com, financeiro@empresa.com');

        app(CompanyNotifier::class)->notify(
            $this->adminCompanyId,
            AppNotification::TYPE_DELIVERY,
            'Entrega concluída',
        );

        Mail::assertSent(NotificationMail::class, function (NotificationMail $mail) {
            return $mail->hasTo('operacao@empresa.com')
                && $mail->hasTo('financeiro@empresa.com');
        });
    }
}
