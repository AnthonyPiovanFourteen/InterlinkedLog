<?php

namespace App\Console\Commands;

use App\Infrastructure\Persistence\MySqlImporter;
use Illuminate\Console\Command;
use Throwable;

/**
 * Migração de uma instalação antiga em MySQL para o PostgreSQL.
 *
 * A origem é a conexão `mysql_legacy` (LEGACY_DB_HOST, LEGACY_DB_PORT,
 * LEGACY_DB_DATABASE, LEGACY_DB_USERNAME, LEGACY_DB_PASSWORD). O destino é o
 * banco da aplicação, já migrado. Tudo roda numa transação e a contagem de
 * cada tabela é conferida antes do commit.
 */
class ImportMysqlCommand extends Command
{
    protected $signature = 'db:import-mysql
        {--dry-run : Só mostra quantas linhas seriam copiadas}
        {--force : Apaga os dados que já existirem no PostgreSQL antes de copiar}';

    protected $description = 'Copia os dados de uma instalação antiga em MySQL para o PostgreSQL';

    public function handle(): int
    {
        $importer = new MySqlImporter;

        try {
            $counts = $importer->sourceCounts();
        } catch (Throwable $e) {
            $this->error('Não foi possível ler o MySQL de origem: '.$e->getMessage());
            $this->line('Confira LEGACY_DB_HOST, LEGACY_DB_DATABASE, LEGACY_DB_USERNAME e LEGACY_DB_PASSWORD.');

            return self::FAILURE;
        }

        $this->table(['Tabela', 'Linhas na origem'], collect($counts)->map(fn ($n, $t) => [$t, $n])->values()->all());

        if (! $importer->sourceIsUpToDate()) {
            $this->error('O MySQL de origem está numa versão antiga do esquema (falta a migration '.MySqlImporter::REQUIRED_SOURCE_MIGRATION.').');
            $this->line('Atualize a instalação antiga (php artisan migrate no MySQL) e rode a importação de novo.');

            return self::FAILURE;
        }

        if ($this->option('dry-run')) {
            return self::SUCCESS;
        }

        $populated = $importer->populatedTargetTables();
        // Sem empresa não há dado de cliente: o que existir é o catálogo de
        // transportadoras que o entrypoint cria no boot, substituído pelo do
        // MySQL. Instalação nova não precisa de --force.
        $fresh = ! isset($populated['companies']);
        if ($populated && ! $fresh && ! $this->option('force')) {
            $this->error('O PostgreSQL já tem dados em: '.implode(', ', array_keys($populated)).'.');
            $this->line('Use --force para apagá-los e copiar de novo (o seed de demonstração, por exemplo).');

            return self::FAILURE;
        }

        try {
            $report = $importer->import(
                truncate: (bool) $this->option('force') || ($populated !== [] && $fresh),
                progress: fn (string $table, int $rows) => $this->line("  {$table}: {$rows} linha(s)"),
            );
        } catch (Throwable $e) {
            $this->error('Importação desfeita: '.$e->getMessage());

            return self::FAILURE;
        }

        $tables = $report['tables'];
        $this->info('Importação concluída — '.array_sum(array_column($tables, 'source')).' linha(s) em '.count($tables).' tabela(s).');

        if ($report['carriers']['invalid_cnpjs'] !== []) {
            $this->warn('CNPJ inválido no MySQL — guardado em legacy_cnpj, cadastro fica sem CNPJ até alguém completar:');
            foreach ($report['carriers']['invalid_cnpjs'] as $line) {
                $this->line("  {$line}");
            }
        }

        if ($report['carriers']['merged'] > 0) {
            $this->warn("Cadastro único: {$report['carriers']['merged']} transportadora(s) duplicada(s) unificada(s):");
            foreach ($report['carriers']['groups'] as $group) {
                $this->line("  {$group['kept']} ← ".implode(', ', $group['removed']));
            }
        }
        $this->line('Os tokens de sessão não são copiados: os usuários precisam entrar de novo.');

        return self::SUCCESS;
    }
}
