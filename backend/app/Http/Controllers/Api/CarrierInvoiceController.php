<?php

namespace App\Http\Controllers\Api;

use App\Application\UseCases\CarrierInvoice\ApproveCarrierInvoiceUseCase;
use App\Application\UseCases\CarrierInvoice\ChangeCarrierInvoiceStatusUseCase;
use App\Application\UseCases\CarrierInvoice\PayCarrierInvoiceUseCase;
use App\Application\UseCases\CarrierInvoice\SaveCarrierInvoiceUseCase;
use App\Domain\Entities\AuditLog;
use App\Domain\Entities\CarrierInvoice;
use App\Domain\Entities\CarrierInvoiceItem;
use App\Domain\Entities\CarrierInvoicePayment;
use App\Domain\Entities\Quotation;
use App\Domain\Entities\Role;
use App\Domain\Exceptions\CarrierInvoiceNotFoundException;
use App\Domain\Repositories\AuditLogRepository;
use App\Domain\Repositories\CarrierInvoiceRepository;
use App\Domain\Repositories\ContractRepository;
use DomainException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class CarrierInvoiceController extends Controller
{
    public function __construct(
        private CarrierInvoiceRepository $invoices,
        private SaveCarrierInvoiceUseCase $saveInvoice,
        private ApproveCarrierInvoiceUseCase $approveInvoice,
        private PayCarrierInvoiceUseCase $payInvoice,
        private ChangeCarrierInvoiceStatusUseCase $changeStatus,
        private AuditLogRepository $auditLogs,
        private ContractRepository $contracts,
    ) {}

    public function index(Request $request): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $validator = Validator::make($request->all(), [
            'status' => 'sometimes|nullable|string|max:30',
            'search' => 'sometimes|nullable|string|max:255',
            'carrier_id' => 'sometimes|nullable|uuid',
            'due_from' => 'sometimes|nullable|date',
            'due_to' => 'sometimes|nullable|date',
            'overdue' => 'sometimes|boolean',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $filters = $request->only(['status', 'search', 'carrier_id', 'due_from', 'due_to']);
        if ($request->has('overdue')) {
            $filters['overdue'] = $request->boolean('overdue');
        }
        $invoices = $this->invoices->findByCompany(
            (string) $request->attributes->get('company_id'),
            $filters,
        );

        return response()->json([
            'data' => array_map(fn (CarrierInvoice $i) => $this->listData($i), $invoices),
        ]);
    }

    public function summary(Request $request): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        return response()->json([
            'data' => $this->invoices->summary(
                (string) $request->attributes->get('company_id'),
            ),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        if ($invalid = $this->validatePayload($request)) {
            return $invalid;
        }

        try {
            $invoice = $this->saveInvoice->execute(
                null,
                (string) $request->attributes->get('company_id'),
                $request->all(),
            );
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->audit($request, 'criada', $invoice);

        return response()->json(['data' => $this->data($invoice)], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        if ($invalid = $this->validatePayload($request)) {
            return $invalid;
        }

        try {
            $invoice = $this->saveInvoice->execute(
                $id,
                (string) $request->attributes->get('company_id'),
                $request->all(),
            );
        } catch (CarrierInvoiceNotFoundException $e) {
            return response()->json(['message' => $e->getMessage()], 404);
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->audit($request, 'atualizada', $invoice);

        return response()->json(['data' => $this->data($invoice)]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $invoice = $this->find($request, $id);
        if (! $invoice) {
            return response()->json(['message' => 'Fatura não encontrada'], 404);
        }

        return response()->json(['data' => $this->data($invoice)]);
    }

    public function approve(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $user = $request->attributes->get('auth_user');

        try {
            $invoice = $this->approveInvoice->execute(
                $id,
                (string) $request->attributes->get('company_id'),
                (string) ($user['id'] ?? ''),
            );
        } catch (CarrierInvoiceNotFoundException $e) {
            return response()->json(['message' => $e->getMessage()], 404);
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->audit($request, 'aprovada', $invoice);

        return response()->json(['data' => $this->data($invoice)]);
    }

    public function pay(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $validator = Validator::make($request->all(), [
            'amount' => 'required|numeric|min:0.01|max:9999999999.99',
            'paid_at' => 'required|date',
            'method' => 'required|in:'.implode(',', CarrierInvoice::PAYMENT_METHODS),
            'reference' => 'nullable|string|max:100',
            'notes' => 'nullable|string|max:1000',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $user = $request->attributes->get('auth_user');

        try {
            $invoice = $this->payInvoice->execute(
                $id,
                (string) $request->attributes->get('company_id'),
                (string) ($user['id'] ?? ''),
                (float) $request->input('amount'),
                (string) $request->input('paid_at'),
                (string) $request->input('method'),
                $request->input('reference'),
                $request->input('notes'),
            );
        } catch (CarrierInvoiceNotFoundException $e) {
            return response()->json(['message' => $e->getMessage()], 404);
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->audit($request, 'pagamento_registrado', $invoice);

        return response()->json(['data' => $this->data($invoice)]);
    }

    public function dispute(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $validator = Validator::make($request->all(), [
            'reason' => 'required|string|min:3|max:1000',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        try {
            $invoice = $this->changeStatus->dispute(
                $id,
                (string) $request->attributes->get('company_id'),
                (string) $request->input('reason'),
            );
        } catch (CarrierInvoiceNotFoundException $e) {
            return response()->json(['message' => $e->getMessage()], 404);
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->audit($request, 'contestada', $invoice);

        return response()->json(['data' => $this->data($invoice)]);
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $validator = Validator::make($request->all(), [
            'reason' => 'required|string|min:3|max:1000',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        try {
            $invoice = $this->changeStatus->cancel(
                $id,
                (string) $request->attributes->get('company_id'),
                (string) $request->input('reason'),
            );
        } catch (CarrierInvoiceNotFoundException $e) {
            return response()->json(['message' => $e->getMessage()], 404);
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $this->audit($request, 'cancelada', $invoice);

        return response()->json(['data' => $this->data($invoice)]);
    }

    public function uploadAttachment(Request $request, string $id): JsonResponse
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $validator = Validator::make($request->all(), [
            'file' => 'required|file|mimes:pdf,xml,jpg,jpeg,png|max:10240',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $invoice = $this->find($request, $id);
        if (! $invoice) {
            return response()->json(['message' => 'Fatura não encontrada'], 404);
        }

        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension() ?: 'bin');
        $path = $file->storeAs(
            'carrier-invoices/'.$invoice->companyId,
            $invoice->id.'.'.$extension,
            'local',
        );

        if ($path === false) {
            return response()->json(['message' => 'Não foi possível salvar o anexo'], 500);
        }

        if ($invoice->attachmentPath && $invoice->attachmentPath !== $path) {
            Storage::disk('local')->delete($invoice->attachmentPath);
        }

        $updated = $invoice->attach($path, $file->getClientOriginalName());
        $this->invoices->save($updated);
        $updated = $this->invoices->findById($id) ?? $updated;

        $this->audit($request, 'anexo_enviado', $updated, null, ['file' => $file->getClientOriginalName()]);

        return response()->json(['data' => $this->data($updated)]);
    }

    public function downloadAttachment(Request $request, string $id)
    {
        if ($denied = $this->adminDenied($request)) {
            return $denied;
        }

        $invoice = $this->find($request, $id);
        if (! $invoice || ! $invoice->attachmentPath) {
            return response()->json(['message' => 'Anexo não encontrado'], 404);
        }

        if (! Storage::disk('local')->exists($invoice->attachmentPath)) {
            return response()->json(['message' => 'Arquivo não encontrado'], 404);
        }

        return Storage::disk('local')->download(
            $invoice->attachmentPath,
            $invoice->attachmentName ?: basename($invoice->attachmentPath),
        );
    }

    private function validatePayload(Request $request): ?JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'carrier_id' => 'required|uuid',
            'invoice_number' => 'required|string|max:60',
            'series' => 'nullable|string|max:20',
            'issued_at' => 'required|date',
            'due_date' => 'required|date|after_or_equal:issued_at',
            'original_due_date' => 'nullable|date',
            'payment_method' => 'nullable|in:'.implode(',', CarrierInvoice::PAYMENT_METHODS),
            'notes' => 'nullable|string|max:2000',
            'items' => 'required|array|min:1|max:200',
            'items.*.contract_id' => 'required|uuid',
            'items.*.charged_value' => 'required|numeric|min:0.01|max:'.Quotation::MAX_MONEY,
            'items.*.approved_value' => 'nullable|numeric|min:0|max:'.Quotation::MAX_MONEY,
            'items.*.cte_number' => 'nullable|string|max:60',
            'items.*.notes' => 'nullable|string|max:1000',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        return null;
    }

    private function find(Request $request, string $id): ?CarrierInvoice
    {
        $invoice = $this->invoices->findById($id);

        return $invoice && $invoice->companyId === $request->attributes->get('company_id')
            ? $invoice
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
    private function listData(CarrierInvoice $i): array
    {
        return [
            'id' => $i->id,
            'carrier_id' => $i->carrierId,
            'carrier_name' => $i->carrierName,
            'invoice_number' => $i->invoiceNumber,
            'series' => $i->series,
            'issued_at' => $i->issuedAt,
            'due_date' => $i->dueDate,
            'charged_total' => $i->chargedTotal,
            'approved_total' => $i->approvedTotal,
            'paid_total' => $i->paidTotal,
            'remaining_total' => $i->remainingTotal(),
            'divergence_total' => $i->divergenceTotal(),
            'status' => $i->status,
            'payment_method' => $i->paymentMethod,
            'items_count' => count($i->items),
            'payments_count' => count($i->payments),
            'has_attachment' => $i->attachmentPath !== null,
            'is_overdue' => $i->isOverdue(),
            'created_at' => $i->createdAt,
            'updated_at' => $i->updatedAt,
        ];
    }

    private function contractHasPod(string $contractId): bool
    {
        $contract = $this->contracts->findById($contractId);

        return $contract !== null && $contract->podPath !== null && $contract->podPath !== '';
    }

    /** @return array<string, mixed> */
    private function data(CarrierInvoice $i): array
    {
        return [
            ...$this->listData($i),
            'original_due_date' => $i->originalDueDate,
            'calculated_total' => $i->calculatedTotal,
            'notes' => $i->notes,
            'status_reason' => $i->statusReason,
            'attachment_name' => $i->attachmentName,
            'approved_at' => $i->approvedAt,
            'approved_by' => $i->approvedBy,
            'paid_at' => $i->paidAt,
            'cancelled_at' => $i->cancelledAt,
            'items' => array_map(fn (CarrierInvoiceItem $item) => [
                'id' => $item->id,
                'contract_id' => $item->contractId,
                'nf_number' => $item->nfNumber,
                'cte_number' => $item->cteNumber,
                'calculated_value' => $item->calculatedValue,
                'charged_value' => $item->chargedValue,
                'approved_value' => $item->approvedValue,
                'divergence' => $item->divergence(),
                'notes' => $item->notes,
                'contract_has_pod' => $this->contractHasPod($item->contractId),
            ], $i->items),
            'payments' => array_map(fn (CarrierInvoicePayment $payment) => [
                'id' => $payment->id,
                'paid_at' => $payment->paidAt,
                'amount' => $payment->amount,
                'method' => $payment->method,
                'reference' => $payment->reference,
                'notes' => $payment->notes,
                'created_at' => $payment->createdAt,
            ], $i->payments),
            'updated_at' => $i->updatedAt,
        ];
    }

    /** @param array<string, mixed>|null $old */
    private function audit(
        Request $request,
        string $action,
        CarrierInvoice $invoice,
        ?array $old = null,
        ?array $new = null,
    ): void {
        $user = $request->attributes->get('auth_user');
        $log = AuditLog::create(
            id: Str::orderedUuid()->toString(),
            companyId: $invoice->companyId,
            userId: (string) ($user['id'] ?? ''),
            userName: (string) ($user['name'] ?? 'Sistema'),
            module: 'Faturas',
            action: $action,
            entityType: 'carrier_invoice',
            entityId: $invoice->id,
            oldValues: $old !== null ? json_encode($old, JSON_UNESCAPED_UNICODE) : null,
            newValues: $new !== null
                ? json_encode($new, JSON_UNESCAPED_UNICODE)
                : json_encode([
                    'status' => $invoice->status,
                    'charged_total' => $invoice->chargedTotal,
                    'approved_total' => $invoice->approvedTotal,
                    'paid_total' => $invoice->paidTotal,
                ], JSON_UNESCAPED_UNICODE),
        );

        $this->auditLogs->save($log);
    }
}
