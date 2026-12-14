<?php

namespace App\Http\Controllers\Api;

use App\Domain\Entities\Company;
use App\Domain\Entities\Role;
use App\Domain\Repositories\CompanyRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Validator;

/** Parâmetros comerciais da empresa. Escrita só por Admin. */
class CompanySettingsController extends Controller
{
    public function __construct(private CompanyRepository $companies) {}

    public function show(Request $request): JsonResponse
    {
        $company = $this->companies->findById((string) $request->attributes->get('company_id'));
        if (! $company) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        return response()->json(['data' => $this->data($company)]);
    }

    public function update(Request $request): JsonResponse
    {
        if ($request->attributes->get('user_role') !== Role::ADMIN) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        $validator = Validator::make($request->all(), [
            'quotation_validity_days' => 'required|integer|min:1|max:90',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $company = $this->companies->findById((string) $request->attributes->get('company_id'));
        if (! $company) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        $updated = new Company(
            id: $company->id,
            name: $company->name,
            cnpj: $company->cnpj,
            plan: $company->plan,
            status: $company->status,
            createdAt: $company->createdAt,
            updatedAt: now()->toIso8601String(),
            notificationEmail: $company->notificationEmail,
            quotationValidityDays: (int) $request->input('quotation_validity_days'),
        );
        $this->companies->save($updated);

        return response()->json(['data' => $this->data($updated)]);
    }

    /** @return array{quotation_validity_days: int} */
    private function data(Company $company): array
    {
        return ['quotation_validity_days' => $company->quotationValidityDays];
    }
}
