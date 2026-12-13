<?php

namespace App\Domain\Entities;

class CarrierInvoice
{
    public const STATUS_RECEIVED = 'RECEBIDA';

    public const STATUS_REVIEW = 'EM_CONFERENCIA';

    public const STATUS_APPROVED = 'APROVADA';

    public const STATUS_DISPUTED = 'CONTESTADA';

    public const STATUS_PAID = 'PAGA';

    public const STATUS_CANCELLED = 'CANCELADA';

    public const PAYMENT_PIX = 'PIX';

    public const PAYMENT_BOLETO = 'BOLETO';

    public const PAYMENT_TRANSFER = 'TRANSFERENCIA';

    public const PAYMENT_CASH = 'DINHEIRO';

    public const PAYMENT_OTHER = 'OUTRO';

    public const PAYMENT_METHODS = [
        self::PAYMENT_PIX,
        self::PAYMENT_BOLETO,
        self::PAYMENT_TRANSFER,
        self::PAYMENT_CASH,
        self::PAYMENT_OTHER,
    ];

    /**
     * @param  array<int, CarrierInvoiceItem>  $items
     * @param  array<int, CarrierInvoicePayment>  $payments
     */
    public function __construct(
        public readonly ?string $id,
        public readonly string $companyId,
        public readonly string $carrierId,
        public readonly string $carrierName,
        public readonly string $invoiceNumber,
        public readonly string $series,
        public readonly string $issuedAt,
        public readonly string $dueDate,
        public readonly string $originalDueDate,
        public readonly float $chargedTotal,
        public readonly float $calculatedTotal,
        public readonly float $approvedTotal,
        public readonly float $paidTotal,
        public readonly string $status,
        public readonly ?string $paymentMethod,
        public readonly ?string $notes,
        public readonly ?string $statusReason,
        public readonly ?string $attachmentPath,
        public readonly ?string $attachmentName,
        public readonly ?string $approvedAt,
        public readonly ?string $approvedBy,
        public readonly ?string $paidAt,
        public readonly ?string $cancelledAt,
        public readonly array $items = [],
        public readonly array $payments = [],
        public readonly string $createdAt = '',
        public readonly string $updatedAt = '',
    ) {}

    /**
     * @param  array<int, CarrierInvoiceItem>  $items
     */
    public static function create(
        string $id,
        string $companyId,
        string $carrierId,
        string $carrierName,
        string $invoiceNumber,
        string $series,
        string $issuedAt,
        string $dueDate,
        string $originalDueDate,
        float $chargedTotal,
        float $calculatedTotal,
        float $approvedTotal,
        ?string $paymentMethod,
        ?string $notes,
        array $items,
    ): self {
        return new self(
            id: $id,
            companyId: $companyId,
            carrierId: $carrierId,
            carrierName: $carrierName,
            invoiceNumber: $invoiceNumber,
            series: $series,
            issuedAt: $issuedAt,
            dueDate: $dueDate,
            originalDueDate: $originalDueDate,
            chargedTotal: $chargedTotal,
            calculatedTotal: $calculatedTotal,
            approvedTotal: $approvedTotal,
            paidTotal: 0.0,
            status: self::STATUS_RECEIVED,
            paymentMethod: $paymentMethod,
            notes: $notes,
            statusReason: null,
            attachmentPath: null,
            attachmentName: null,
            approvedAt: null,
            approvedBy: null,
            paidAt: null,
            cancelledAt: null,
            items: $items,
        );
    }

    /**
     * Atualiza o rascunho (cabeçalho + itens) enquanto a fatura ainda não foi
     * aprovada. Pagamentos e anexo são preservados.
     *
     * @param  array<int, CarrierInvoiceItem>  $items
     */
    public function withDraft(
        string $carrierId,
        string $carrierName,
        string $invoiceNumber,
        string $series,
        string $issuedAt,
        string $dueDate,
        string $originalDueDate,
        float $chargedTotal,
        float $calculatedTotal,
        float $approvedTotal,
        ?string $paymentMethod,
        ?string $notes,
        array $items,
    ): self {
        return new self(
            id: $this->id,
            companyId: $this->companyId,
            carrierId: $carrierId,
            carrierName: $carrierName,
            invoiceNumber: $invoiceNumber,
            series: $series,
            issuedAt: $issuedAt,
            dueDate: $dueDate,
            originalDueDate: $originalDueDate,
            chargedTotal: $chargedTotal,
            calculatedTotal: $calculatedTotal,
            approvedTotal: $approvedTotal,
            paidTotal: $this->paidTotal,
            status: $this->status,
            paymentMethod: $paymentMethod,
            notes: $notes,
            statusReason: $this->statusReason,
            attachmentPath: $this->attachmentPath,
            attachmentName: $this->attachmentName,
            approvedAt: $this->approvedAt,
            approvedBy: $this->approvedBy,
            paidAt: $this->paidAt,
            cancelledAt: $this->cancelledAt,
            items: $items,
            payments: $this->payments,
            createdAt: $this->createdAt,
            updatedAt: now()->toIso8601String(),
        );
    }

    public function approve(string $userId, string $at): self
    {
        return $this->copyWith(
            status: self::STATUS_APPROVED,
            clearStatusReason: true,
            approvedAt: $at,
            approvedBy: $userId,
            updatedAt: $at,
        );
    }

    public function registerPayment(CarrierInvoicePayment $payment, string $at): self
    {
        $payments = [...$this->payments, $payment];
        $paidTotal = round(array_sum(array_map(fn (CarrierInvoicePayment $p) => $p->amount, $payments)), 2);
        $paid = $paidTotal >= round($this->approvedTotal - 0.01, 2);

        return $this->copyWith(
            paidTotal: $paidTotal,
            status: $paid ? self::STATUS_PAID : self::STATUS_APPROVED,
            paidAt: $paid ? $at : null,
            payments: $payments,
            updatedAt: $at,
        );
    }

    public function dispute(string $reason, string $at): self
    {
        return $this->copyWith(
            status: self::STATUS_DISPUTED,
            statusReason: $reason,
            updatedAt: $at,
        );
    }

    public function cancel(string $reason, string $at): self
    {
        return $this->copyWith(
            status: self::STATUS_CANCELLED,
            statusReason: $reason,
            cancelledAt: $at,
            updatedAt: $at,
        );
    }

    public function attach(?string $path, ?string $name): self
    {
        return $this->copyWith(
            attachmentPath: $path,
            attachmentName: $name,
            updatedAt: now()->toIso8601String(),
        );
    }

    public function remainingTotal(): float
    {
        return max(0.0, round($this->approvedTotal - $this->paidTotal, 2));
    }

    public function divergenceTotal(): float
    {
        return round($this->chargedTotal - $this->approvedTotal, 2);
    }

    public function isOverdue(?string $today = null): bool
    {
        if (in_array($this->status, [self::STATUS_PAID, self::STATUS_CANCELLED], true)) {
            return false;
        }

        return $this->dueDate < ($today ?? now()->toDateString());
    }

    private function copyWith(
        ?string $status = null,
        ?string $statusReason = null,
        bool $clearStatusReason = false,
        ?float $paidTotal = null,
        ?string $paidAt = null,
        ?string $approvedAt = null,
        ?string $approvedBy = null,
        ?string $cancelledAt = null,
        ?string $attachmentPath = null,
        ?string $attachmentName = null,
        ?array $payments = null,
        ?string $updatedAt = null,
    ): self {
        return new self(
            id: $this->id,
            companyId: $this->companyId,
            carrierId: $this->carrierId,
            carrierName: $this->carrierName,
            invoiceNumber: $this->invoiceNumber,
            series: $this->series,
            issuedAt: $this->issuedAt,
            dueDate: $this->dueDate,
            originalDueDate: $this->originalDueDate,
            chargedTotal: $this->chargedTotal,
            calculatedTotal: $this->calculatedTotal,
            approvedTotal: $this->approvedTotal,
            paidTotal: $paidTotal ?? $this->paidTotal,
            status: $status ?? $this->status,
            paymentMethod: $this->paymentMethod,
            notes: $this->notes,
            statusReason: $clearStatusReason ? null : ($statusReason ?? $this->statusReason),
            attachmentPath: $attachmentPath ?? $this->attachmentPath,
            attachmentName: $attachmentName ?? $this->attachmentName,
            approvedAt: $approvedAt ?? $this->approvedAt,
            approvedBy: $approvedBy ?? $this->approvedBy,
            paidAt: $paidAt ?? $this->paidAt,
            cancelledAt: $cancelledAt ?? $this->cancelledAt,
            items: $this->items,
            payments: $payments ?? $this->payments,
            createdAt: $this->createdAt,
            updatedAt: $updatedAt ?? $this->updatedAt,
        );
    }
}
