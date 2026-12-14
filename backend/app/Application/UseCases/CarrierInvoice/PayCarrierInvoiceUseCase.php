<?php

namespace App\Application\UseCases\CarrierInvoice;

use App\Domain\Entities\CarrierInvoice;
use App\Domain\Entities\CarrierInvoicePayment;
use App\Domain\Exceptions\CarrierInvoiceNotFoundException;
use App\Domain\Repositories\CarrierInvoiceRepository;
use App\Domain\Repositories\ContractRepository;
use DomainException;
use Illuminate\Support\Str;

class PayCarrierInvoiceUseCase
{
    public function __construct(
        private CarrierInvoiceRepository $invoices,
        private ContractRepository $contracts,
    ) {}

    public function execute(
        string $invoiceId,
        string $companyId,
        string $userId,
        float $amount,
        string $paidAt,
        string $method,
        ?string $reference = null,
        ?string $notes = null,
    ): CarrierInvoice {
        $invoice = $this->invoices->findById($invoiceId);
        if (! $invoice || $invoice->companyId !== $companyId) {
            throw new CarrierInvoiceNotFoundException;
        }

        if ($invoice->status !== CarrierInvoice::STATUS_APPROVED) {
            throw new DomainException('A fatura precisa estar aprovada para receber pagamento');
        }

        if ($amount <= 0) {
            throw new DomainException('O valor do pagamento precisa ser maior que zero');
        }
        if (! in_array($method, CarrierInvoice::PAYMENT_METHODS, true)) {
            throw new DomainException('Forma de pagamento inválida');
        }

        // Sem POD não há prova de entrega: o pagamento fica bloqueado para
        // todas as NFs vinculadas à fatura.
        $missingPod = [];
        foreach ($invoice->items as $item) {
            $contract = $this->contracts->findById($item->contractId);
            if (! $contract || $contract->podPath === null || $contract->podPath === '') {
                $missingPod[] = $item->nfNumber;
            }
        }
        if ($missingPod !== []) {
            throw new DomainException(
                'Pagamento bloqueado: contrato sem comprovante de entrega (POD) para a NF '
                .implode(', ', array_unique($missingPod)).'.'
            );
        }

        $remaining = $invoice->remainingTotal();
        if (round($amount, 2) > $remaining + 0.01) {
            throw new DomainException('O pagamento não pode ultrapassar o saldo aprovado da fatura');
        }

        $payment = new CarrierInvoicePayment(
            id: Str::orderedUuid()->toString(),
            paidAt: $paidAt,
            amount: round($amount, 2),
            method: $method,
            reference: $reference !== null && trim($reference) !== '' ? trim($reference) : null,
            notes: $notes !== null && trim($notes) !== '' ? trim($notes) : null,
            createdBy: $userId,
        );

        $updated = $invoice->registerPayment($payment, now()->toIso8601String());
        $this->invoices->save($updated);

        return $this->invoices->findById($invoiceId) ?? $updated;
    }
}
