<?php

namespace App\Infrastructure\Persistence;

use App\Domain\Entities\Carrier;
use App\Domain\Entities\Cnpj;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * Copia os dados de uma instalação antiga (MySQL) para o PostgreSQL.
 *
 * O esquema de destino vem das migrations — o importador só copia linhas.
 * Copia a interseção de colunas, então funciona com um MySQL em versão mais
 * antiga do esquema: coluna nova fica com o default da migration.
 *
 * Tabelas transitórias (cache, sessões, fila) não vêm: o efeito é que todos
 * precisam fazer login de novo, porque o token de sessão vive no cache.
 *
 * O MySQL não tinha cadastro único de transportadoras: a mesma pode vir duas
 * vezes. Os índices do cadastro único saem durante a cópia, o consolidador
 * unifica as duplicatas (repontando tabelas, contratos e credenciais) e os
 * índices voltam — tudo na mesma transação.
 */
class MySqlImporter
{
    /** Ordem de dependência das chaves estrangeiras: pai antes de filho. */
    public const TABLES = [
        'companies',
        'users',
        'carriers',
        'freight_tables',
        'freight_table_routes',
        'freight_table_weight_ranges',
        'freight_table_fees',
        'subscriptions',
        'quotations',
        'quotation_results',
        'contracts',
        'tracking_events',
        'audit_logs',
        'system_logs',
        'carrier_credentials',
        'quotation_gateway_attempts',
    ];

    /**
     * Tabelas que só existem no PostgreSQL (atendimento): não vêm do MySQL,
     * mas o --force as apaga junto (FK para companies), então contam como
     * "destino com dados".
     */
    public const TARGET_ONLY_TABLES = ['support_conversations', 'support_messages', 'support_ai_turns'];

    /**
     * Última migration da era MySQL. Antes dela havia migrations de DADOS
     * (status 'Ativo' → 'Ativa', company_id nas tabelas de frete) que o
     * PostgreSQL não reaplica: origem mais antiga precisa ser atualizada antes.
     */
    public const REQUIRED_SOURCE_MIGRATION = '2026_09_28_120000_add_tracking_mode_to_contracts';

    /** Colunas de UF: o MySQL comparava sem caixa ("sp" = "SP"), o PostgreSQL não. */
    private const UF_COLUMNS = [
        'companies' => ['uf'],
        'carriers' => ['origin_uf'],
        'freight_table_routes' => ['origin_uf', 'destination_uf'],
        'quotations' => ['destination_state'],
        'contracts' => ['destination_state'],
    ];

    private const CHUNK = 500;

    public function __construct(
        private string $source = 'mysql_legacy',
        private ?string $target = null,
    ) {}

    /** @return array<string,int> linhas por tabela na origem (só as que existem lá) */
    public function sourceCounts(): array
    {
        $counts = [];
        foreach (self::TABLES as $table) {
            if (Schema::connection($this->source)->hasTable($table)) {
                $counts[$table] = DB::connection($this->source)->table($table)->count();
            }
        }

        return $counts;
    }

    /** A origem está na versão do esquema que o importador entende? */
    public function sourceIsUpToDate(): bool
    {
        return Schema::connection($this->source)->hasTable('migrations')
            && DB::connection($this->source)->table('migrations')->where('migration', self::REQUIRED_SOURCE_MIGRATION)->exists();
    }

    /** @return array<string,int> tabelas de destino que já têm dados */
    public function populatedTargetTables(): array
    {
        $populated = [];
        foreach ([...self::TABLES, ...self::TARGET_ONLY_TABLES] as $table) {
            $count = DB::connection($this->target)->table($table)->count();
            if ($count > 0) {
                $populated[$table] = $count;
            }
        }

        return $populated;
    }

    /**
     * Copia tudo numa transação: ou o PostgreSQL fica com todos os dados, ou
     * fica como estava.
     *
     * @param  callable(string,int):void|null  $progress
     * @return array{tables: array<string,array{source:int,target:int}>, carriers: array{merged:int, credentials_dropped:int, groups: array, invalid_cnpjs: string[]}}
     */
    public function import(bool $truncate = false, ?callable $progress = null): array
    {
        $target = DB::connection($this->target);

        if ($target->getDriverName() !== 'pgsql') {
            throw new RuntimeException('O destino da importação precisa ser PostgreSQL.');
        }

        $report = [];
        $registry = [];

        $target->transaction(function () use ($target, $truncate, $progress, &$report, &$registry) {
            if ($truncate) {
                $target->statement('TRUNCATE TABLE '.implode(', ', [...self::TABLES, ...self::TARGET_ONLY_TABLES]).' CASCADE');
            }

            $consolidator = new CarrierRegistryConsolidator($this->target);
            $consolidator->dropConstraints();

            foreach (self::TABLES as $table) {
                if (! Schema::connection($this->source)->hasTable($table)) {
                    continue;
                }

                $copied = $this->copyTable($table);
                $report[$table] = [
                    'source' => DB::connection($this->source)->table($table)->count(),
                    'target' => $target->table($table)->count(),
                ];

                if ($progress) {
                    $progress($table, $copied);
                }
            }

            $registry = $consolidator->run();
            $consolidator->addConstraints();

            // A unificação tira linhas de carriers (e, se as duas tinham, a
            // credencial repetida): recontar e somar de volta o que ela removeu.
            $report['carriers']['target'] = $target->table('carriers')->count() + $registry['merged'];
            if (isset($report['carrier_credentials'])) {
                $report['carrier_credentials']['target'] = $target->table('carrier_credentials')->count()
                    + $registry['credentials_dropped'];
            }

            foreach ($report as $table => $counts) {
                if ($counts['source'] !== $counts['target']) {
                    throw new RuntimeException(
                        "Contagem divergente em {$table}: origem {$counts['source']}, destino {$counts['target']}"
                    );
                }
            }
        });

        return ['tables' => $report, 'carriers' => $registry];
    }

    private function copyTable(string $table): int
    {
        $targetColumns = collect(Schema::connection($this->target)->getColumns($table))
            ->keyBy('name');
        $sourceColumns = Schema::connection($this->source)->getColumnListing($table);

        $columns = array_values(array_filter(
            $sourceColumns,
            fn ($c) => $targetColumns->has($c)
        ));
        $booleans = $targetColumns
            ->filter(fn ($c) => $c['type_name'] === 'bool')
            ->keys()
            ->all();

        $copied = 0;
        DB::connection($this->source)
            ->table($table)
            ->select($columns)
            ->orderBy(in_array('id', $columns, true) ? 'id' : $columns[0])
            ->chunk(self::CHUNK, function ($rows) use ($table, $booleans, &$copied) {
                $batch = $rows->map(function ($row) use ($table, $booleans) {
                    $row = (array) $row;
                    if ($table === 'carriers') {
                        // Colunas do cadastro único que o MySQL não tinha. CNPJ
                        // inválido vai para legacy_cnpj no consolidador.
                        $row['name_key'] = Carrier::nameKey((string) $row['name']);
                        $row['cnpj'] = Cnpj::format((string) $row['cnpj']);
                    }
                    foreach (self::UF_COLUMNS[$table] ?? [] as $column) {
                        if (isset($row[$column]) && is_string($row[$column])) {
                            $row[$column] = strtoupper(trim($row[$column]));
                        }
                    }
                    // O MySQL guarda boolean como tinyint (0/1); o PostgreSQL
                    // recusa inteiro em coluna boolean.
                    foreach ($booleans as $column) {
                        if (array_key_exists($column, $row) && $row[$column] !== null) {
                            $row[$column] = (bool) $row[$column];
                        }
                    }

                    return $row;
                })->all();

                DB::connection($this->target)->table($table)->insert($batch);
                $copied += count($batch);
            });

        return $copied;
    }
}
