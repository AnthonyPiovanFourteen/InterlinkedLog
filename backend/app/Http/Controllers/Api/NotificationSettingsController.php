<?php

namespace App\Http\Controllers\Api;

use App\Domain\Entities\Company;
use App\Domain\Entities\NotificationPreferences;
use App\Domain\Entities\Role;
use App\Domain\Repositories\CompanyRepository;
use App\Domain\Repositories\NotificationPreferencesRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Validator;

/**
 * E-mail e canais (sino/e-mail) das notificações da empresa. Vazio no e-mail
 * desliga o canal externo; o sino continua conforme a matriz.
 */
class NotificationSettingsController extends Controller
{
    public function __construct(
        private CompanyRepository $companies,
        private NotificationPreferencesRepository $preferences,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $companyId = (string) $request->attributes->get('company_id');
        $company = $this->companies->findById($companyId);
        if (! $company) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        $preferences = $this->preferences->findByCompany($companyId)
            ?? NotificationPreferences::defaults($companyId);

        return response()->json(['data' => $this->data($company->notificationEmail, $preferences)]);
    }

    public function update(Request $request): JsonResponse
    {
        if ($request->attributes->get('user_role') !== Role::ADMIN) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        $validator = Validator::make($request->all(), [
            'notification_email' => [
                'nullable', 'string', 'max:255',
                function (string $attribute, mixed $value, \Closure $fail) {
                    if ($value === null || trim((string) $value) === '') {
                        return;
                    }
                    foreach (explode(',', (string) $value) as $email) {
                        if (! filter_var(trim($email), FILTER_VALIDATE_EMAIL)) {
                            $fail('Informe e-mails válidos, separados por vírgula.');

                            return;
                        }
                    }
                },
            ],
            'preferences' => 'sometimes|array:RASTREIO,ENTREGA,ATRASO,POD',
            'preferences.*' => 'array:in_app,email',
            'preferences.*.in_app' => 'sometimes|boolean',
            'preferences.*.email' => 'required|boolean',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $companyId = (string) $request->attributes->get('company_id');
        $company = $this->companies->findById($companyId);
        if (! $company) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        $email = $company->notificationEmail;
        if ($request->has('notification_email')) {
            $email = $this->normalizeEmails($request->input('notification_email'));

            $this->companies->save(new Company(
                id: $company->id,
                name: $company->name,
                cnpj: $company->cnpj,
                plan: $company->plan,
                status: $company->status,
                createdAt: $company->createdAt,
                updatedAt: now()->toIso8601String(),
                notificationEmail: $email,
            ));
        }

        $preferences = $this->preferences->findByCompany($companyId)
            ?? NotificationPreferences::defaults($companyId);

        if ($request->has('preferences')) {
            /** @var array<string, array{in_app: bool, email: bool}> $incoming */
            $incoming = (array) $request->input('preferences');
            foreach ($incoming as $type => $channels) {
                $preferences = $preferences->with(
                    $type,
                    true,
                    (bool) $channels['email'],
                );
            }

            $this->preferences->save($preferences);
        }

        return response()->json(['data' => $this->data($email, $preferences)]);
    }

    /** @return array{notification_email: string|null, preferences: array<string, array{in_app: bool, email: bool}>} */
    private function data(?string $email, NotificationPreferences $preferences): array
    {
        return [
            'notification_email' => $email,
            'preferences' => $preferences->toArray(),
        ];
    }

    private function normalizeEmails(mixed $value): ?string
    {
        $emails = array_values(array_filter(array_map(
            'trim',
            explode(',', (string) $value),
        )));

        return $emails === [] ? null : implode(', ', $emails);
    }
}
