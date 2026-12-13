<?php

namespace App\Http\Controllers\Api;

use App\Domain\Entities\Company;
use App\Domain\Entities\Role;
use App\Domain\Repositories\CompanyRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Validator;

/**
 * E-mail que recebe os alertas da empresa (entrega, ocorrência, atraso e POD).
 * Vazio desliga o canal; o sino in-app continua funcionando.
 */
class NotificationSettingsController extends Controller
{
    public function __construct(private CompanyRepository $companies) {}

    public function show(Request $request): JsonResponse
    {
        $company = $this->companies->findById((string) $request->attributes->get('company_id'));
        if (! $company) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        return response()->json([
            'data' => ['notification_email' => $company->notificationEmail],
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        if ($request->attributes->get('user_role') !== Role::ADMIN) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        $validator = Validator::make($request->all(), [
            'notification_email' => 'nullable|email:rfc|max:255',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $company = $this->companies->findById((string) $request->attributes->get('company_id'));
        if (! $company) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        $email = $request->input('notification_email') ?: null;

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

        return response()->json([
            'data' => ['notification_email' => $email],
        ]);
    }
}
