<?php

namespace Tests\Feature;

use App\Application\Services\CompanyNotifier;
use App\Domain\Entities\AppNotification;
use App\Domain\Repositories\CompanyRepository;
use App\Jobs\SendNotificationEmailJob;
use App\Mail\NotificationMail;
use Illuminate\Support\Facades\Mail;

class NotificationEmailTest extends ApiTestCase
{
    public function test_admin_sets_and_clears_notification_email(): void
    {
        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'alertas@empresa.com',
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.notification_email', 'alertas@empresa.com');

        $this->assertDatabaseHas('companies', [
            'id' => $this->adminCompanyId,
            'notification_email' => 'alertas@empresa.com',
        ]);

        $this->getJson('/api/v1/notifications/settings', $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.notification_email', 'alertas@empresa.com');

        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => null,
        ], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.notification_email', null);

        $this->assertDatabaseHas('companies', [
            'id' => $this->adminCompanyId,
            'notification_email' => null,
        ]);
    }

    public function test_invalid_email_is_rejected(): void
    {
        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'nao-e-um-email',
        ], $this->authHeaders())
            ->assertStatus(422)
            ->assertJsonValidationErrors('notification_email');
    }

    public function test_non_admin_cannot_change_notification_email(): void
    {
        $user = $this->createTenantUser('sem-permissao@interlinked.io');

        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'alertas@empresa.com',
        ], $this->authHeaders($user['token']))
            ->assertStatus(403);

        $this->assertDatabaseHas('companies', [
            'id' => $this->adminCompanyId,
            'notification_email' => null,
        ]);
    }

    public function test_notification_sends_email_when_company_has_address(): void
    {
        Mail::fake();

        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'alertas@empresa.com',
        ], $this->authHeaders())->assertOk();

        app(CompanyNotifier::class)->notify(
            $this->adminCompanyId,
            AppNotification::TYPE_DELIVERY,
            'Entrega concluída',
            'NF 123 entregue por Jadlog.',
        );

        Mail::assertSent(NotificationMail::class, function (NotificationMail $mail) {
            return $mail->hasTo('alertas@empresa.com')
                && $mail->title === 'Entrega concluída'
                && $mail->body === 'NF 123 entregue por Jadlog.';
        });

        $this->assertDatabaseHas('app_notifications', [
            'company_id' => $this->adminCompanyId,
            'type' => 'ENTREGA',
        ]);
    }

    public function test_notification_without_address_does_not_send_email(): void
    {
        Mail::fake();

        app(CompanyNotifier::class)->notify(
            $this->adminCompanyId,
            AppNotification::TYPE_TRACKING,
            'Ocorrência no rastreio',
        );

        Mail::assertNothingSent();
    }

    public function test_job_reads_address_at_send_time(): void
    {
        Mail::fake();

        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => 'alertas@empresa.com',
        ], $this->authHeaders())->assertOk();

        $job = new SendNotificationEmailJob(
            $this->adminCompanyId,
            AppNotification::TYPE_DELAY,
            'Entrega atrasada',
        );

        // O admin desliga o canal antes de o worker pegar o job.
        $this->putJson('/api/v1/notifications/settings', [
            'notification_email' => null,
        ], $this->authHeaders())->assertOk();

        $job->handle(app(CompanyRepository::class));

        Mail::assertNothingSent();
    }
}
