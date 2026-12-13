<?php

namespace App\Application\UseCases\CarrierInvoice;

use App\Domain\Entities\CarrierInvoice;
use App\Domain\Exceptions\CarrierInvoiceNotFoundException;
use App\Domain\Repositories\CarrierInvoiceRepository;
use DomainException;

class ChangeCarrierInvoiceStatusUseCase
{
    public function __construct(private CarrierInvoiceRepository $invoices) {}

    public function dispute(string $invoiceId, string $companyId, string $reason): CarrierInvoice
    {
        $invoice = $this->load($invoiceId, $companyId);

        if (in_array($invoice->status, [
            CarrierInvoice::STATUS_PAID,
            CarrierInvoice::STATUS_CANCELLED,
        ], true)) {
            throw new DomainException('Esta fatura não pode ser contestada');
        }

        $updated = $invoice->dispute(trim($reason), now()->toIso8601String());
        $this->invoices->save($updated);

        return $this->invoices->findById($invoiceId) ?? $updated;
    }

    public function cancel(string $invoiceId, string $companyId, string $reason): CarrierInvoice
    {
        $invoice = $this->load($invoiceId, $companyId);

        if (in_array($invoice->status, [
            CarrierInvoice::STATUS_PAID,
            CarrierInvoice::STATUS_CANCELLED,
        ], true)) {
            throw new DomainException('Esta fatura não pode ser cancelada');
        }
        if ($invoice->paidTotal > 0) {
            throw new DomainException('Uma fatura com pagamento registrado não pode ser cancelada');
        }

        $updated = $invoice->cancel(trim($reason), now()->toIso8601String());
        $this->invoices->save($updated);

        return $this->invoices->findById($invoiceId) ?? $updated;
    }

    private function load(string $invoiceId, string $companyId): CarrierInvoice
    {
        $invoice = $this->invoices->findById($invoiceId);
        if (! $invoice || $invoice->companyId !== $companyId) {
            throw new CarrierInvoiceNotFoundException;
        }

        return $invoice;
    }
}
