<?php

namespace App\Http\Controllers\Api;

use App\Domain\Entities\Carrier;
use App\Domain\Entities\CarrierStatus;
use App\Domain\Entities\Cnpj;
use App\Domain\Entities\Role;
use App\Domain\Exceptions\CarrierAlreadyRegisteredException;
use App\Domain\Exceptions\CarrierInUseException;
use App\Domain\Exceptions\CnpjLookupUnavailableException;
use App\Domain\Repositories\CarrierCredentialRepository;
use App\Domain\Repositories\CarrierRepository;
use App\Domain\Services\CarrierGateway;
use App\Domain\Services\CnpjLookupService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Cadastro único de transportadoras: uma linha por empresa (raiz de CNPJ),
 * compartilhada por todos os tenants. Tabela de frete e credencial de API
 * continuam sendo de cada empresa cliente.
 */
class CarrierController extends Controller
{
    /** @param  iterable<CarrierGateway>  $gateways */
    public function __construct(
        private CarrierRepository $repository,
        private CarrierCredentialRepository $credentials,
        private CnpjLookupService $cnpjLookup,
        private iterable $gateways,
    ) {}

    private function isAdmin(Request $request): bool
    {
        return $request->attributes->get('user_role') === Role::ADMIN;
    }

    private function adminDenied(): JsonResponse
    {
        return response()->json(['message' => 'Acesso restrito a administradores'], 403);
    }

    public function index(Request $request): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $configured = $this->credentials->activeForCompany($companyId);

        $carriers = $this->repository->findAll();
        $data = array_map(fn (Carrier $c) => [
            'id' => $c->id,
            'name' => $c->name,
            'legal_name' => $c->legalName,
            'cnpj' => $c->cnpj,
            'origin_city' => $c->originCity,
            'origin_state' => $c->originState,
            'status' => $c->status,
            'contact_name' => $c->contactName,
            'contact_phone' => $c->contactPhone,
            'contact_email' => $c->contactEmail,
            // Integração é opcional e por transportadora: o tenant pode
            // integrar a Rodonaves e deixar as demais na tabela.
            'gateway' => $this->gatewayFor($c),
            'integrated' => isset($configured[$c->id]),
        ], $carriers);

        return response()->json(['data' => $data]);
    }

    /**
     * Antes de cadastrar: a transportadora já está no cadastro único? Se não
     * estiver, devolve os dados da Receita para preencher o formulário.
     */
    public function lookup(Request $request): JsonResponse
    {
        $cnpj = (string) $request->query('cnpj', '');

        if (! Cnpj::isValid($cnpj)) {
            return response()->json(['errors' => ['cnpj' => ['CNPJ inválido']]], 422);
        }

        $registered = $this->repository->findByCnpjRoot($cnpj);
        if ($registered) {
            return response()->json(['data' => [
                'registered' => $this->summary($registered),
                'receita' => null,
            ]]);
        }

        try {
            $receita = $this->cnpjLookup->lookup($cnpj);
        } catch (CnpjLookupUnavailableException $e) {
            return response()->json([
                'data' => ['registered' => null, 'receita' => null, 'incomplete' => null],
                'message' => $e->getMessage(),
            ]);
        }

        // "Braspress" do catálogo, ainda sem CNPJ, e a Receita devolvendo
        // "Braspress Transportes Urgentes Ltda": é para completar aquele
        // cadastro, não criar outro.
        $incomplete = $receita
            ? $this->repository->findIncompleteMatch($receita['trade_name'], $receita['legal_name'])
            : null;

        return response()->json(['data' => [
            'registered' => null,
            'receita' => $receita,
            'incomplete' => $incomplete ? $this->summary($incomplete) : null,
        ]]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return $this->adminDenied();
        }

        $validator = Validator::make($request->all(), [
            'name' => 'required|string|max:255',
            'legal_name' => 'nullable|string|max:255',
            'cnpj' => 'required|string|max:18',
            'origin_city' => 'required|string|max:255',
            'origin_state' => 'required|string|size:2',
            'contact_name' => 'nullable|string|max:255',
            'contact_phone' => 'nullable|string|max:20',
            'contact_email' => 'nullable|email',
        ]);
        $validator->after(function ($v) use ($request) {
            if (! Cnpj::isValid((string) $request->input('cnpj'))) {
                $v->errors()->add('cnpj', 'CNPJ inválido');
            }
        });

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $duplicate = $this->repository->findDuplicate(
            $request->input('name'), $request->input('cnpj'), legalName: (string) $request->input('legal_name', ''),
        );
        if ($duplicate) {
            return $this->alreadyRegistered($duplicate);
        }

        $carrier = Carrier::create(
            id: Str::orderedUuid()->toString(),
            name: trim($request->input('name')),
            cnpj: Cnpj::format($request->input('cnpj')),
            originCity: $request->input('origin_city'),
            originState: strtoupper($request->input('origin_state')),
            contactName: $request->input('contact_name') ?? '',
            contactPhone: $request->input('contact_phone') ?? '',
            contactEmail: $request->input('contact_email') ?? '',
            legalName: $request->input('legal_name') ?? '',
        );

        try {
            $this->repository->save($carrier);
        } catch (CarrierAlreadyRegisteredException) {
            return $this->alreadyRegisteredAfterRace($carrier->name, $carrier->cnpj);
        }

        return response()->json(['data' => ['id' => $carrier->id, 'name' => $carrier->name]], 201);
    }

    public function show(string $id): JsonResponse
    {
        $carrier = $this->repository->findById($id);
        if (! $carrier) {
            return response()->json(['message' => 'Transportadora não encontrada'], 404);
        }

        return response()->json(['data' => [
            'id' => $carrier->id, 'name' => $carrier->name, 'legal_name' => $carrier->legalName,
            'cnpj' => $carrier->cnpj,
            'origin_city' => $carrier->originCity, 'origin_state' => $carrier->originState,
            'status' => $carrier->status, 'contact_name' => $carrier->contactName,
            'contact_phone' => $carrier->contactPhone, 'contact_email' => $carrier->contactEmail,
        ]]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return $this->adminDenied();
        }

        $carrier = $this->repository->findById($id);
        if (! $carrier) {
            return response()->json(['message' => 'Transportadora não encontrada'], 404);
        }

        $validator = Validator::make($request->all(), [
            'name' => 'sometimes|string|max:255',
            'legal_name' => 'nullable|string|max:255',
            'cnpj' => 'sometimes|string|max:18',
            'origin_city' => 'sometimes|string|max:255',
            'origin_state' => 'sometimes|string|size:2',
            'status' => 'sometimes|string|in:'.implode(',', CarrierStatus::all()),
            'contact_name' => 'nullable|string|max:255',
            'contact_phone' => 'nullable|string|max:20',
            'contact_email' => 'nullable|email',
        ]);
        $validator->after(function ($v) use ($request, $carrier) {
            if (! $request->has('cnpj')) {
                return;
            }
            $informed = Cnpj::format((string) $request->input('cnpj'));
            if ($informed !== $carrier->cnpj && ! Cnpj::isValid($informed)) {
                $v->errors()->add('cnpj', 'CNPJ inválido');
            }
        });

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $name = trim($request->input('name', $carrier->name));
        $cnpj = $request->has('cnpj') ? Cnpj::format($request->input('cnpj')) : $carrier->cnpj;
        $cnpjChanged = $cnpj !== $carrier->cnpj;

        $duplicate = $this->repository->findDuplicate($name, $cnpj, $carrier->id);
        if ($duplicate) {
            return $this->alreadyRegistered($duplicate);
        }

        // CNPJ novo é conferido na Receita: o nome tem que ser o da empresa
        // dona do CNPJ. Evita prender o cadastro do catálogo no CNPJ de outra
        // transportadora, por engano ou de propósito. Sem resposta da Receita
        // (fora do ar, CNPJ ainda não publicado) não há como conferir.
        if ($cnpjChanged) {
            try {
                $receita = $this->cnpjLookup->lookup($cnpj);
            } catch (CnpjLookupUnavailableException) {
                $receita = null;
            }
            if ($receita && ! $this->sameCompany($name, $receita)) {
                return response()->json([
                    'message' => "O CNPJ {$cnpj} é de \"{$receita['legal_name']}\" na Receita, não de \"{$name}\". Confira o número.",
                    'errors' => ['cnpj' => ['CNPJ de outra empresa']],
                    'data' => ['receita' => $receita],
                ], 422);
            }
        }

        // O cadastro é compartilhado: se outra empresa usa esta transportadora,
        // uma empresa só pode COMPLETAR o que está em branco. Renomear,
        // inativar ou trocar dados preenchidos mudaria a cotação e os
        // documentos dos outros clientes.
        $companyId = $request->attributes->get('company_id');
        $changed = $this->changedFilledFields($carrier, $request, $name);
        if ($changed !== [] && $this->repository->usageByOtherCompanies($carrier->id, $companyId) > 0) {
            return response()->json([
                'message' => 'Transportadora usada por outras empresas: só é possível completar dados em branco. '
                    .'Para deixar de usá-la, inative as suas tabelas de frete e integrações.',
                'data' => ['fields' => $changed],
            ], 409);
        }

        $updated = new Carrier(
            id: $carrier->id, name: $name,
            cnpj: $cnpj,
            originCity: $request->input('origin_city', $carrier->originCity),
            originState: strtoupper($request->input('origin_state', $carrier->originState)),
            status: $request->input('status', $carrier->status),
            contactName: $request->input('contact_name', $carrier->contactName) ?? '',
            contactPhone: $request->input('contact_phone', $carrier->contactPhone) ?? '',
            contactEmail: $request->input('contact_email', $carrier->contactEmail) ?? '',
            createdAt: $carrier->createdAt, updatedAt: now()->toIso8601String(),
            legalName: $request->input('legal_name', $carrier->legalName) ?? '',
        );

        try {
            // Completar o CNPJ é condicional (só grava se ainda estiver em
            // branco): de duas empresas completando juntas, uma perde.
            if ($carrier->cnpj === '' && $cnpj !== '' && ! $this->repository->claimCnpj($carrier->id, $cnpj)) {
                return response()->json(['message' => 'O CNPJ desta transportadora acabou de ser preenchido por outra empresa. Recarregue a lista.'], 409);
            }
            $this->repository->save($updated);
        } catch (CarrierAlreadyRegisteredException) {
            return $this->alreadyRegisteredAfterRace($updated->name, $updated->cnpj, $updated->id);
        }

        return response()->json(['data' => ['id' => $updated->id, 'name' => $updated->name, 'status' => $updated->status]]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return $this->adminDenied();
        }

        if (! $this->repository->findById($id)) {
            return response()->json(['message' => 'Transportadora não encontrada'], 404);
        }

        // O cadastro é de todas as empresas e as chaves estrangeiras apagam em
        // cascata: excluir uma transportadora em uso levaria junto tabelas e
        // contratos de outros clientes. Em uso, o caminho é inativar.
        $usage = $this->repository->usage($id);
        if (array_sum($usage) > 0) {
            return $this->inUse($usage);
        }

        try {
            $this->repository->delete($id);
        } catch (CarrierInUseException) {
            return $this->inUse($this->repository->usage($id));
        }

        return response()->json(['message' => 'Transportadora removida']);
    }

    private function inUse(array $usage): JsonResponse
    {
        return response()->json([
            'message' => sprintf(
                'Transportadora em uso (%d tabela(s) de frete, %d contrato(s), %d cotação(ões), %d integração(ões)). '
                .'Para deixar de usá-la, inative as suas tabelas de frete e integrações.',
                $usage['freight_tables'], $usage['contracts'], $usage['quotation_results'], $usage['credentials'],
            ),
            'data' => ['usage' => $usage],
        ], 409);
    }

    /** O nome do cadastro é o da empresa dona do CNPJ na Receita (fantasia ou razão social). */
    private function sameCompany(string $name, array $receita): bool
    {
        foreach ([$receita['trade_name'], $receita['legal_name']] as $official) {
            if (Carrier::nameIsPartOf($name, $official) || Carrier::nameIsPartOf($official, $name)) {
                return true;
            }
        }

        return false;
    }

    /** Campos já preenchidos que a requisição altera (completar um vazio não conta). */
    private function changedFilledFields(Carrier $carrier, Request $request, string $name): array
    {
        $current = [
            'cnpj' => $carrier->cnpj,
            'name' => $carrier->name,
            'legal_name' => $carrier->legalName,
            'origin_city' => $carrier->originCity,
            'origin_state' => $carrier->originState,
            'status' => $carrier->status,
            'contact_name' => $carrier->contactName,
            'contact_phone' => $carrier->contactPhone,
            'contact_email' => $carrier->contactEmail,
        ];

        $changed = [];
        foreach ($current as $field => $value) {
            if ((string) $value === '' || ! $request->has($field)) {
                continue;
            }
            $new = match ($field) {
                'name' => $name,
                'cnpj' => Cnpj::format((string) $request->input('cnpj')),
                'origin_state' => strtoupper((string) $request->input($field)),
                default => (string) $request->input($field),
            };
            // Reativar é sempre permitido: quem inativou pode ter sido a única
            // empresa que usava, e a próxima não pode ficar presa.
            if ($field === 'status' && $new === CarrierStatus::ATIVA) {
                continue;
            }
            if ($new !== (string) $value) {
                $changed[] = $field;
            }
        }

        return $changed;
    }

    /** O banco recusou por duplicidade (requisição concorrente): devolve quem venceu. */
    private function alreadyRegisteredAfterRace(string $name, string $cnpj, ?string $exceptId = null): JsonResponse
    {
        $existing = $this->repository->findDuplicate($name, $cnpj, $exceptId);

        return $existing
            ? $this->alreadyRegistered($existing)
            : response()->json(['message' => 'Transportadora já está no cadastro único'], 409);
    }

    private function alreadyRegistered(Carrier $existing): JsonResponse
    {
        return response()->json([
            'message' => "Transportadora já está no cadastro único como \"{$existing->name}\"",
            'data' => $this->summary($existing),
        ], 409);
    }

    private function summary(Carrier $carrier): array
    {
        return [
            'id' => $carrier->id,
            'name' => $carrier->name,
            'legal_name' => $carrier->legalName,
            'cnpj' => $carrier->cnpj,
            'origin_city' => $carrier->originCity,
            'origin_state' => $carrier->originState,
            'status' => $carrier->status,
        ];
    }

    /** Gateway que atende esta transportadora, ou null se não há integração. */
    private function gatewayFor(Carrier $carrier): ?string
    {
        foreach ($this->gateways as $gateway) {
            if ($gateway->supports($carrier)) {
                return $gateway->name();
            }
        }

        return null;
    }
}
