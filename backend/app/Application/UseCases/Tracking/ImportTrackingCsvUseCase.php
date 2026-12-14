<?php

namespace App\Application\UseCases\Tracking;

use App\Application\Services\CompanyNotifier;
use App\Domain\Entities\AppNotification;
use App\Domain\Entities\Contract;
use App\Domain\Entities\TrackingEvent;
use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\TrackingEventRepository;
use App\Infrastructure\Persistence\TextMatch;
use DomainException;
use Illuminate\Support\Str;

/**
 * Importa um relatório CSV de rastreio (portal da transportadora) para
 * contratos manuais. Cada linha vira um evento idempotente pelo external_id;
 * o status só avança e as notificações seguem as mesmas regras do evento
 * manual.
 */
class ImportTrackingCsvUseCase
{
    private const MAX_ROWS = 1000;

    /** Cabeçalhos aceitos => coluna interna. */
    private const COLUMNS = [
        'contract_id' => 'contract_id',
        'id_contrato' => 'contract_id',
        'document_number' => 'document_number',
        'documento' => 'document_number',
        'nf_number' => 'nf_number',
        'nf' => 'nf_number',
        'nota_fiscal' => 'nf_number',
        'cte_number' => 'cte_number',
        'cte' => 'cte_number',
        'title' => 'title',
        'evento' => 'title',
        'status' => 'title',
        'date' => 'date',
        'data' => 'date',
        'time' => 'time',
        'hora' => 'time',
        'observation' => 'observation',
        'observacao' => 'observation',
        'external_id' => 'external_id',
        'id_externo' => 'external_id',
    ];

    /** Título normalizado => status do contrato. */
    private const STATUS_BY_TITLE = [
        'coleta agendada' => Contract::STATUS_SCHEDULED,
        'coletado' => Contract::STATUS_COLLECTED,
        'em transito' => Contract::STATUS_IN_TRANSIT,
        'unidade de distribuicao' => Contract::STATUS_DISTRIBUTION,
        'saiu para entrega' => Contract::STATUS_OUT_FOR_DELIVERY,
        'entregue' => Contract::STATUS_DELIVERED,
    ];

    private const STATUS_RANK = [
        Contract::STATUS_SCHEDULED => 0,
        Contract::STATUS_COLLECTED => 1,
        Contract::STATUS_IN_TRANSIT => 2,
        Contract::STATUS_DISTRIBUTION => 3,
        Contract::STATUS_OUT_FOR_DELIVERY => 4,
        Contract::STATUS_DELIVERED => 5,
    ];

    public function __construct(
        private ContractRepository $contracts,
        private TrackingEventRepository $events,
        private CompanyNotifier $notifier,
    ) {}

    /** @return array{imported: int, skipped: int, errors: array<int, array{line: int, message: string}>} */
    public function execute(string $companyId, string $contents): array
    {
        $contents = ltrim($contents, "\xEF\xBB\xBF");
        $lines = array_values(array_filter(
            preg_split('/\r\n|\n|\r/', $contents) ?: [],
            fn (string $line) => trim($line) !== '',
        ));

        if (count($lines) < 2) {
            throw new DomainException('CSV vazio ou sem linhas de dados.');
        }

        $delimiter = substr_count($lines[0], ';') > substr_count($lines[0], ',') ? ';' : ',';
        $header = array_map(function (string $column): string {
            $key = strtolower(trim($column));

            return self::COLUMNS[$key] ?? $key;
        }, str_getcsv($lines[0], $delimiter, '"', ''));

        foreach (['title', 'date', 'time'] as $required) {
            if (! in_array($required, $header, true)) {
                throw new DomainException("Coluna obrigatória ausente: {$required}.");
            }
        }

        $identifiers = ['contract_id', 'document_number', 'nf_number', 'cte_number'];
        if (array_intersect($identifiers, $header) === []) {
            throw new DomainException('Informe contract_id, document_number, nf_number ou cte_number.');
        }

        $rows = array_slice($lines, 1);
        if (count($rows) > self::MAX_ROWS) {
            throw new DomainException('O CSV passa de '.self::MAX_ROWS.' linhas; divida o arquivo.');
        }

        $imported = 0;
        $skipped = 0;
        $errors = [];
        /** @var array<string, array<string, true>> $existing */
        $existing = [];
        /** @var array<string, array{contract: Contract, status: string, rank: int}> $nextStatus */
        $nextStatus = [];

        foreach ($rows as $index => $line) {
            $lineNumber = $index + 2;
            $values = str_getcsv($line, $delimiter, '"', '');
            $row = [];
            foreach ($header as $position => $column) {
                $row[$column] = trim((string) ($values[$position] ?? ''));
            }

            $filters = [];
            foreach ($identifiers as $column) {
                if (($row[$column] ?? '') !== '') {
                    $filters[$column] = $row[$column];
                }
            }

            if ($filters === [] || $row['title'] === '' || $row['date'] === '' || $row['time'] === '') {
                $errors[] = ['line' => $lineNumber, 'message' => 'Identificador, título, data e hora são obrigatórios.'];

                continue;
            }

            $contract = $this->contracts->findForCompanyByIdentifiers($companyId, $filters);
            if (! $contract) {
                $errors[] = ['line' => $lineNumber, 'message' => 'Contratação não encontrada nesta empresa.'];

                continue;
            }
            if ($contract->isAutoTracked()) {
                $errors[] = ['line' => $lineNumber, 'message' => 'Contratação em modo automático; o CSV é só para o modo manual.'];

                continue;
            }

            $date = $this->parseDate($row['date']);
            $time = $this->parseTime($row['time']);
            if ($date === null || $time === null) {
                $errors[] = ['line' => $lineNumber, 'message' => 'Data ou hora inválida. Use AAAA-MM-DD (ou DD/MM/AAAA) e HH:MM.'];

                continue;
            }

            $existing[$contract->id] ??= collect($this->events->findByContract($contract->id))
                ->mapWithKeys(fn (TrackingEvent $event) => [(string) $event->externalId => true])
                ->all();

            $externalId = ($row['external_id'] ?? '') !== ''
                ? $row['external_id']
                : 'csv-'.sha1($contract->id.'|'.$row['title'].'|'.$date.'|'.$time);

            if (isset($existing[$contract->id][$externalId])) {
                $skipped++;

                continue;
            }

            $this->events->save(TrackingEvent::create(
                id: Str::orderedUuid()->toString(),
                contractId: $contract->id,
                title: $row['title'],
                date: $date,
                time: $time,
                observation: ($row['observation'] ?? '') !== '' ? $row['observation'] : null,
                origin: TrackingEvent::ORIGIN_MANUAL,
                externalId: $externalId,
            ));
            $existing[$contract->id][$externalId] = true;
            $imported++;

            $rank = $nextStatus[$contract->id]['rank'] ?? (self::STATUS_RANK[$contract->status] ?? -1);
            $next = self::STATUS_BY_TITLE[TextMatch::normalize($row['title'])] ?? null;
            if ($next !== null && ($nextRank = self::STATUS_RANK[$next]) > $rank) {
                $nextStatus[$contract->id] = ['contract' => $contract, 'status' => $next, 'rank' => $nextRank];
            }

            $this->notify($contract, $row['title']);
        }

        foreach ($nextStatus as $entry) {
            if ($entry['contract']->status !== $entry['status']) {
                $this->contracts->save($entry['contract']->withStatus($entry['status'], now()->toIso8601String()));
            }
        }

        return ['imported' => $imported, 'skipped' => $skipped, 'errors' => $errors];
    }

    private function parseDate(string $value): ?string
    {
        foreach (['Y-m-d', 'd/m/Y', 'd-m-Y'] as $format) {
            $date = \DateTimeImmutable::createFromFormat('!'.$format, $value);
            if ($date && $date->format($format) === $value) {
                return $date->format('Y-m-d');
            }
        }

        return null;
    }

    private function parseTime(string $value): ?string
    {
        if (! preg_match('/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/', $value, $matches)) {
            return null;
        }

        return sprintf('%02d:%02d', (int) $matches[1], (int) $matches[2]);
    }

    private function notify(Contract $contract, string $title): void
    {
        $normalized = TextMatch::normalize($title);

        if (str_contains($normalized, 'entregue')) {
            $this->notifier->notify(
                $contract->companyId,
                AppNotification::TYPE_DELIVERY,
                'Entrega concluída',
                "NF {$contract->nfNumber} entregue por {$contract->carrierName}.",
                $contract->id,
            );
        } elseif (str_contains($normalized, 'ocorrencia') || str_contains($normalized, 'atraso')) {
            $this->notifier->notify(
                $contract->companyId,
                AppNotification::TYPE_TRACKING,
                'Ocorrência no rastreio',
                "NF {$contract->nfNumber}: {$title}.",
                $contract->id,
            );
        }
    }
}
