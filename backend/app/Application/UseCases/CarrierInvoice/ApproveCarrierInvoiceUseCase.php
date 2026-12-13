<?php

namespace App\Application\UseCases\CarrierInvoice;

use App\Domain\Entities\CarrierInvoice;
use App\Domain\Exceptions\CarrierInvoiceNotFoundException;
use App\Domain\Repositories\CarrierInvoiceRepository;
use DomainException;

class ApproveCarrierInvoiceUseCase
{
    public function __construct(private CarrierInvoiceRepository $invoices) {}

    public function execute(string $invoiceId, string $companyId, string $userId): CarrierInvoice
    {
        $invoice = $this->invoices->findById($invoiceId);
        if (! $invoice || $invoice->companyId !== $companyId) {
            throw new CarrierInvoiceNotFoundException;
        }

        if (! in_array($invoice->status, [
            CarrierInvoice::STATUS_RECEIVED,
            CarrierInvoice::STATUS_REVIEW,
            CarrierInvoice::STATUS_DISPUTED,
        ], true)) {
            throw new DomainException('Esta fatura não está em uma etapa que permite aprovação');
        }

        if ($invoice->approvedTotal <= 0) {
            throw new DomainException('O valor aprovado precisa ser maior que zero');
        }

        $approved = $invoice->approve($userId, now()->toIso8601String());
        $this->invoices->save($approved);

        return $this->invoices->findById($invoiceId) ?? $approved;
    }
}
