<?php

namespace App\Application\UseCases\CarrierInvoice;

use App\Domain\Entities\CarrierInvoice;
use App\Domain\Entities\CarrierInvoiceItem;
use App\Domain\Exceptions\CarrierInvoiceNotFoundException;
use App\Domain\Repositories\CarrierInvoiceRepository;
use App\Domain\Repositories\CarrierRepository;
use App\Domain\Repositories\ContractRepository;
use DomainException;
use Illuminate\Support\Str;

class SaveCarrierInvoiceUseCase
{
    public function __construct(
        private CarrierInvoiceRepository $invoices,
        private ContractRepository $contracts,
        private CarrierRepository $carriers,
    ) {}

    /**
     * Cria ou atualiza o rascunho da fatura. A atualização só é permitida antes
     * da aprovação, para o valor aprovado não mudar depois de conferido.
     *
     * @param  array<string, mixed>  $data
     */
    public function execute(?string $invoiceId, string $companyId, array $data): CarrierInvoice
    {
        $carrier = $this->carriers->findById((string) $data['carrier_id']);
        if (! $carrier) {
            throw new DomainException('Transportadora não encontrada');
        }

        $series = trim((string) ($data['series'] ?? ''));
        $invoiceNumber = trim((string) $data['invoice_number']);

        if ($this->invoices->existsByNumber(
            $companyId,
            $carrier->id,
            $invoiceNumber,
            $series,
            $invoiceId,
        )) {
            throw new DomainException('Já existe uma fatura com este número e série para a transportadora');
        }

        $existing = null;
        if ($invoiceId !== null) {
            $existing = $this->invoices->findById($invoiceId);
            if (! $existing || $existing->companyId !== $companyId) {
                throw new CarrierInvoiceNotFoundException;
            }
            if (! in_array($existing->status, [
                CarrierInvoice::STATUS_RECEIVED,
                CarrierInvoice::STATUS_REVIEW,
            ], true)) {
                throw new DomainException('Só é possível editar faturas recebidas ou em conferência');
            }
        }

        $contracts = collect($this->contracts->findByCompany($companyId))->keyBy('id');
        $items = [];
        $seenContracts = [];
        $chargedTotal = 0.0;
        $calculatedTotal = 0.0;
        $approvedTotal = 0.0;

        foreach ($data['items'] as $row) {
            $contractId = (string) ($row['contract_id'] ?? '');
            $contract = $contracts->get($contractId);

            if (! $contract) {
                throw new DomainException('Contrato não encontrado nesta empresa');
            }
            if (isset($seenContracts[$contractId])) {
                throw new DomainException('O mesmo contrato não pode aparecer duas vezes na fatura');
            }
            if ($contract->carrierId !== $carrier->id) {
                throw new DomainException('Todos os contratos da fatura precisam ser da transportadora selecionada');
            }

            $charged = round((float) ($row['charged_value'] ?? 0), 2);
            $approved = round((float) ($row['approved_value'] ?? $charged), 2);

            if ($charged <= 0) {
                throw new DomainException('O valor cobrado de cada item precisa ser maior que zero');
            }
            if ($approved < 0 || $approved > $charged + 0.01) {
                throw new DomainException('O valor aprovado não pode ser maior que o valor cobrado');
            }

            $cte = trim((string) ($row['cte_number'] ?? $contract->cteNumber ?? ''));

            $items[] = new CarrierInvoiceItem(
                id: null,
                contractId: $contract->id,
                nfNumber: $contract->nfNumber,
                cteNumber: $cte !== '' ? $cte : null,
                calculatedValue: round($contract->finalValue, 2),
                chargedValue: $charged,
                approvedValue: $approved,
                notes: isset($row['notes']) ? trim((string) $row['notes']) : null,
            );

            $seenContracts[$contractId] = true;
            $chargedTotal += $charged;
            $calculatedTotal += $contract->finalValue;
            $approvedTotal += $approved;
        }

        if ($items === []) {
            throw new DomainException('Informe pelo menos um contrato na fatura');
        }

        $chargedTotal = round($chargedTotal, 2);
        $calculatedTotal = round($calculatedTotal, 2);
        $approvedTotal = round($approvedTotal, 2);
        $paymentMethod = $data['payment_method'] ?? null;
        $notes = isset($data['notes']) ? trim((string) $data['notes']) : null;

        if ($existing) {
            $invoice = $existing->withDraft(
                carrierId: $carrier->id,
                carrierName: $carrier->name,
                invoiceNumber: $invoiceNumber,
                series: $series,
                issuedAt: (string) $data['issued_at'],
                dueDate: (string) $data['due_date'],
                originalDueDate: (string) ($data['original_due_date'] ?? $data['due_date']),
                chargedTotal: $chargedTotal,
                calculatedTotal: $calculatedTotal,
                approvedTotal: $approvedTotal,
                paymentMethod: $paymentMethod,
                notes: $notes,
                items: $items,
            );
        } else {
            $invoice = CarrierInvoice::create(
                id: Str::orderedUuid()->toString(),
                companyId: $companyId,
                carrierId: $carrier->id,
                carrierName: $carrier->name,
                invoiceNumber: $invoiceNumber,
                series: $series,
                issuedAt: (string) $data['issued_at'],
                dueDate: (string) $data['due_date'],
                originalDueDate: (string) ($data['original_due_date'] ?? $data['due_date']),
                chargedTotal: $chargedTotal,
                calculatedTotal: $calculatedTotal,
                approvedTotal: $approvedTotal,
                paymentMethod: $paymentMethod,
                notes: $notes,
                items: $items,
            );
        }

        $this->invoices->save($invoice);

        return $this->invoices->findById($invoice->id) ?? $invoice;
    }
}
