<?php

namespace App\Infrastructure\Repositories\Eloquent;

use App\Domain\Entities\CarrierInvoice as CarrierInvoiceEntity;
use App\Domain\Entities\CarrierInvoiceItem;
use App\Domain\Entities\CarrierInvoicePayment;
use App\Domain\Repositories\CarrierInvoiceRepository;
use App\Models\CarrierInvoice;
use App\Models\CarrierInvoiceItem as CarrierInvoiceItemModel;
use App\Models\CarrierInvoicePayment as CarrierInvoicePaymentModel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class EloquentCarrierInvoiceRepository implements CarrierInvoiceRepository
{
    public function findById(string $id): ?CarrierInvoiceEntity
    {
        $model = CarrierInvoice::with(['items', 'payments'])->find($id);

        return $model ? $this->toEntity($model) : null;
    }

    public function findByCompany(string $companyId, array $filters = []): array
    {
        $query = CarrierInvoice::with(['items', 'payments'])
            ->where('company_id', $companyId);

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }
        if (! empty($filters['carrier_id'])) {
            $query->where('carrier_id', $filters['carrier_id']);
        }
        if (! empty($filters['search'])) {
            $search = trim((string) $filters['search']);
            $query->where(function ($q) use ($search) {
                $q->where('invoice_number', 'ilike', "%{$search}%")
                    ->orWhere('series', 'ilike', "%{$search}%")
                    ->orWhere('carrier_name', 'ilike', "%{$search}%");
            });
        }
        if (! empty($filters['due_from'])) {
            $query->whereDate('due_date', '>=', $filters['due_from']);
        }
        if (! empty($filters['due_to'])) {
            $query->whereDate('due_date', '<=', $filters['due_to']);
        }
        if (($filters['overdue'] ?? false) === true) {
            $query->whereDate('due_date', '<', now()->toDateString())
                ->whereNotIn('status', [
                    CarrierInvoiceEntity::STATUS_PAID,
                    CarrierInvoiceEntity::STATUS_CANCELLED,
                ]);
        }

        return $query->orderBy('due_date')->orderBy('created_at')
            ->get()
            ->map(fn (CarrierInvoice $m) => $this->toEntity($m))
            ->all();
    }

    public function save(CarrierInvoiceEntity $invoice): void
    {
        DB::transaction(function () use ($invoice) {
            $id = $invoice->id ?? Str::orderedUuid()->toString();

            CarrierInvoice::updateOrCreate(
                ['id' => $id],
                [
                    'id' => $id,
                    'company_id' => $invoice->companyId,
                    'carrier_id' => $invoice->carrierId,
                    'carrier_name' => $invoice->carrierName,
                    'invoice_number' => $invoice->invoiceNumber,
                    'series' => $invoice->series,
                    'issued_at' => $invoice->issuedAt,
                    'due_date' => $invoice->dueDate,
                    'original_due_date' => $invoice->originalDueDate,
                    'charged_total' => $invoice->chargedTotal,
                    'calculated_total' => $invoice->calculatedTotal,
                    'approved_total' => $invoice->approvedTotal,
                    'paid_total' => $invoice->paidTotal,
                    'status' => $invoice->status,
                    'payment_method' => $invoice->paymentMethod,
                    'notes' => $invoice->notes,
                    'status_reason' => $invoice->statusReason,
                    'attachment_path' => $invoice->attachmentPath,
                    'attachment_name' => $invoice->attachmentName,
                    'approved_at' => $invoice->approvedAt,
                    'approved_by' => $invoice->approvedBy,
                    'paid_at' => $invoice->paidAt,
                    'cancelled_at' => $invoice->cancelledAt,
                    'created_at' => $invoice->createdAt ?: now(),
                    'updated_at' => $invoice->updatedAt ?: now(),
                ]
            );

            $itemIds = [];
            foreach ($invoice->items as $item) {
                $itemId = $item->id ?? Str::orderedUuid()->toString();
                $itemIds[] = $itemId;

                CarrierInvoiceItemModel::updateOrCreate(
                    ['id' => $itemId],
                    [
                        'id' => $itemId,
                        'carrier_invoice_id' => $id,
                        'contract_id' => $item->contractId,
                        'nf_number' => $item->nfNumber,
                        'cte_number' => $item->cteNumber,
                        'calculated_value' => $item->calculatedValue,
                        'charged_value' => $item->chargedValue,
                        'approved_value' => $item->approvedValue,
                        'notes' => $item->notes,
                    ]
                );
            }

            $staleItems = CarrierInvoiceItemModel::where('carrier_invoice_id', $id);
            if ($itemIds !== []) {
                $staleItems->whereNotIn('id', $itemIds);
            }
            $staleItems->delete();

            foreach ($invoice->payments as $payment) {
                $paymentId = $payment->id ?? Str::orderedUuid()->toString();

                CarrierInvoicePaymentModel::updateOrCreate(
                    ['id' => $paymentId],
                    [
                        'id' => $paymentId,
                        'carrier_invoice_id' => $id,
                        'paid_at' => $payment->paidAt,
                        'amount' => $payment->amount,
                        'method' => $payment->method,
                        'reference' => $payment->reference,
                        'notes' => $payment->notes,
                        'created_by' => $payment->createdBy,
                    ]
                );
            }
        });
    }

    public function existsByNumber(
        string $companyId,
        string $carrierId,
        string $invoiceNumber,
        string $series,
        ?string $exceptId = null,
    ): bool {
        return CarrierInvoice::where('company_id', $companyId)
            ->where('carrier_id', $carrierId)
            ->where('invoice_number', $invoiceNumber)
            ->where('series', $series)
            ->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))
            ->exists();
    }

    public function summary(string $companyId): array
    {
        $invoices = CarrierInvoice::where('company_id', $companyId)->get();
        $today = now()->toDateString();
        $soon = now()->addDays(7)->toDateString();
        $monthStart = now()->startOfMonth()->toDateString();
        $monthEnd = now()->endOfMonth()->toDateString();

        $openStatuses = [
            CarrierInvoiceEntity::STATUS_RECEIVED,
            CarrierInvoiceEntity::STATUS_REVIEW,
            CarrierInvoiceEntity::STATUS_APPROVED,
        ];

        $open = $invoices->whereIn('status', $openStatuses);
        $overdue = $open->filter(fn (CarrierInvoice $i) => $i->due_date->toDateString() < $today);
        $dueSoon = $open->filter(
            fn (CarrierInvoice $i) => $i->due_date->toDateString() >= $today
                && $i->due_date->toDateString() <= $soon
        );
        $paid = $invoices->where('status', CarrierInvoiceEntity::STATUS_PAID);
        $paidThisMonth = $paid->filter(
            fn (CarrierInvoice $i) => $i->paid_at
                && $i->paid_at->toDateString() >= $monthStart
                && $i->paid_at->toDateString() <= $monthEnd
        );
        $disputed = $invoices->where('status', CarrierInvoiceEntity::STATUS_DISPUTED);

        return [
            'open_count' => $open->count(),
            'open_total' => round((float) $open->sum('charged_total'), 2),
            'overdue_count' => $overdue->count(),
            'overdue_total' => round((float) $overdue->sum('charged_total'), 2),
            'due_soon_count' => $dueSoon->count(),
            'due_soon_total' => round((float) $dueSoon->sum('charged_total'), 2),
            'paid_count' => $paid->count(),
            'paid_total' => round((float) $paid->sum('paid_total'), 2),
            'paid_this_month_total' => round((float) $paidThisMonth->sum('paid_total'), 2),
            'disputed_count' => $disputed->count(),
            'disputed_total' => round((float) $disputed->sum('charged_total'), 2),
            'divergence_total' => round(
                (float) $invoices
                    ->where('status', '!=', CarrierInvoiceEntity::STATUS_CANCELLED)
                    ->sum(fn (CarrierInvoice $i) => (float) $i->charged_total - (float) $i->approved_total),
                2
            ),
        ];
    }

    private function toEntity(CarrierInvoice $model): CarrierInvoiceEntity
    {
        return new CarrierInvoiceEntity(
            id: $model->id,
            companyId: $model->company_id,
            carrierId: $model->carrier_id,
            carrierName: $model->carrier_name,
            invoiceNumber: $model->invoice_number,
            series: $model->series ?? '',
            issuedAt: $model->issued_at->toDateString(),
            dueDate: $model->due_date->toDateString(),
            originalDueDate: $model->original_due_date->toDateString(),
            chargedTotal: (float) $model->charged_total,
            calculatedTotal: (float) $model->calculated_total,
            approvedTotal: (float) $model->approved_total,
            paidTotal: (float) $model->paid_total,
            status: $model->status,
            paymentMethod: $model->payment_method,
            notes: $model->notes,
            statusReason: $model->status_reason,
            attachmentPath: $model->attachment_path,
            attachmentName: $model->attachment_name,
            approvedAt: $model->approved_at?->toIso8601String(),
            approvedBy: $model->approved_by,
            paidAt: $model->paid_at?->toIso8601String(),
            cancelledAt: $model->cancelled_at?->toIso8601String(),
            items: $model->items->map(fn (CarrierInvoiceItemModel $item) => new CarrierInvoiceItem(
                id: $item->id,
                contractId: $item->contract_id,
                nfNumber: $item->nf_number,
                cteNumber: $item->cte_number,
                calculatedValue: (float) $item->calculated_value,
                chargedValue: (float) $item->charged_value,
                approvedValue: (float) $item->approved_value,
                notes: $item->notes,
            ))->all(),
            payments: $model->payments->map(fn (CarrierInvoicePaymentModel $payment) => new CarrierInvoicePayment(
                id: $payment->id,
                paidAt: $payment->paid_at->toDateString(),
                amount: (float) $payment->amount,
                method: $payment->method,
                reference: $payment->reference,
                notes: $payment->notes,
                createdBy: $payment->created_by,
                createdAt: $payment->created_at?->toIso8601String() ?? '',
            ))->all(),
            createdAt: $model->created_at?->toIso8601String() ?? '',
            updatedAt: $model->updated_at?->toIso8601String() ?? '',
        );
    }
}
