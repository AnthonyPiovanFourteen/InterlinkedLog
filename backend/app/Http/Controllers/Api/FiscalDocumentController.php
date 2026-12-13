<?php

namespace App\Http\Controllers\Api;

use App\Application\UseCases\FiscalDocument\LinkFiscalDocumentUseCase;
use App\Application\UseCases\FiscalDocument\StoreFiscalDocumentUseCase;
use App\Domain\Entities\AuditLog;
use App\Domain\Entities\FiscalDocument;
use App\Domain\Entities\Role;
use App\Domain\Exceptions\FiscalDocumentNotFoundException;
use App\Domain\Repositories\AuditLogRepository;
use App\Domain\Repositories\FiscalDocumentRepository;
use App\Infrastructure\Services\FiscalDocumentParser;
use DomainException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class FiscalDocumentController extends Controller
{
    public function __construct(
        private FiscalDocumentRepository $documents,
        private StoreFiscalDocumentUseCase $storeDocument,
        private LinkFiscalDocumentUseCase $linkDocument,
        private FiscalDocumentParser $parser,
        private AuditLogRepository $auditLogs,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'type' => 'sometimes|nullable|in:NFE,CTE',
            'search' => 'sometimes|nullable|string|max:255',
            'contract_id' => 'sometimes|nullable|uuid',
            'issued_from' => 'sometimes|nullable|date',
            'issued_to' => 'sometimes|nullable|date',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $documents = $this->documents->findByCompany(
            (string) $request->attributes->get('company_id'),
            $request->only(['type', 'search', 'contract_id', 'issued_from', 'issued_to']),
        );

        return response()->json([
            'data' => array_map(fn (FiscalDocument $d) => $this->data($d), $documents),
        ]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $document = $this->find($request, $id);
        if (! $document) {
            return response()->json(['message' => 'Documento fiscal não encontrado'], 404);
        }

        return response()->json(['data' => $this->data($document)]);
    }

    public function store(Request $request): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $validator = Validator::make($request->all(), [
            'type' => 'required|in:NFE,CTE',
            'file' => 'required|file|mimes:xml|max:10240',
            'contract_id' => 'nullable|uuid',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $file = $request->file('file');
        if (! $file) {
            return response()->json(['message' => 'Arquivo XML não enviado'], 422);
        }

        $companyId = (string) $request->attributes->get('company_id');
        $user = $request->attributes->get('auth_user');
        $path = $file->storeAs(
            'fiscal-documents/'.$companyId,
            Str::orderedUuid()->toString().'.xml',
            'local',
        );

        if ($path === false) {
            return response()->json(['message' => 'Não foi possível salvar o XML'], 500);
        }

        try {
            $type = (string) $request->input('type');
            $parsed = $this->parser->parse($type, $file->getPathname());
            $document = $this->storeDocument->execute(
                $companyId,
                (string) ($user['id'] ?? ''),
                $type,
                $path,
                $file->getClientOriginalName(),
                $request->input('contract_id'),
                $parsed,
            );
        } catch (DomainException $e) {
            Storage::disk('local')->delete($path);

            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\Throwable $e) {
            Storage::disk('local')->delete($path);

            throw $e;
        }

        $this->audit($request, 'enviado', $document);

        return response()->json(['data' => $this->data($document)], 201);
    }

    public function link(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $validator = Validator::make($request->all(), [
            'contract_id' => 'nullable|uuid',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        try {
            $document = $this->linkDocument->execute(
                $id,
                (string) $request->attributes->get('company_id'),
                $request->input('contract_id'),
            );
        } catch (FiscalDocumentNotFoundException $e) {
            return response()->json(['message' => $e->getMessage()], 404);
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->audit($request, 'vinculado', $document);

        return response()->json(['data' => $this->data($document)]);
    }

    public function download(Request $request, string $id)
    {
        $document = $this->find($request, $id);
        if (! $document || ! $document->xmlPath) {
            return response()->json(['message' => 'XML não encontrado'], 404);
        }
        if (! Storage::disk('local')->exists($document->xmlPath)) {
            return response()->json(['message' => 'Arquivo não encontrado'], 404);
        }

        return Storage::disk('local')->download(
            $document->xmlPath,
            $document->xmlName ?: basename($document->xmlPath),
        );
    }

    private function find(Request $request, string $id): ?FiscalDocument
    {
        $document = $this->documents->findById($id);

        return $document && $document->companyId === $request->attributes->get('company_id')
            ? $document
            : null;
    }

    private function isAdmin(Request $request): bool
    {
        return $request->attributes->get('user_role') === Role::ADMIN;
    }

    private function adminDenied(Request $request): ?JsonResponse
    {
        return $this->isAdmin($request)
            ? null
            : response()->json(['message' => 'Acesso restrito a administradores'], 403);
    }

    /** @return array<string, mixed> */
    private function data(FiscalDocument $d): array
    {
        return [
            'id' => $d->id,
            'type' => $d->type,
            'access_key' => $d->accessKey,
            'series' => $d->series,
            'number' => $d->number,
            'issued_at' => $d->issuedAt,
            'status' => $d->status,
            'issuer_cnpj' => $d->issuerCnpj,
            'issuer_name' => $d->issuerName,
            'recipient_cnpj' => $d->recipientCnpj,
            'recipient_name' => $d->recipientName,
            'total_value' => $d->totalValue,
            'weight' => $d->weight,
            'volume' => $d->volume,
            'item_count' => $d->itemCount,
            'nfe_keys' => $d->nfeKeys,
            'contract_id' => $d->contractId,
            'has_xml' => $d->xmlPath !== null,
            'xml_name' => $d->xmlName,
            'notes' => $d->notes,
            'created_at' => $d->createdAt,
            'updated_at' => $d->updatedAt,
        ];
    }

    /** @param array<string, mixed>|null $old */
    private function audit(
        Request $request,
        string $action,
        FiscalDocument $document,
        ?array $old = null,
    ): void {
        $user = $request->attributes->get('auth_user');
        $log = AuditLog::create(
            id: Str::orderedUuid()->toString(),
            companyId: $document->companyId,
            userId: (string) ($user['id'] ?? ''),
            userName: (string) ($user['name'] ?? 'Sistema'),
            module: 'Documentos fiscais',
            action: $action,
            entityType: 'fiscal_document',
            entityId: $document->id,
            oldValues: $old !== null ? json_encode($old, JSON_UNESCAPED_UNICODE) : null,
            newValues: json_encode([
                'type' => $document->type,
                'access_key' => $document->accessKey,
                'contract_id' => $document->contractId,
            ], JSON_UNESCAPED_UNICODE),
        );

        $this->auditLogs->save($log);
    }
}
