<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Comparação de texto no PostgreSQL.
 *
 * No MySQL a collation utf8mb4_unicode_ci fazia o LIKE ignorar acento e caixa
 * ("Marilia" casava com "Marília") e o índice único de e-mail ignorava caixa.
 * O PostgreSQL compara byte a byte, então as duas garantias passam a ser
 * explícitas:
 *
 * - extensão unaccent + função imutável `immutable_unaccent`, que pode entrar
 *   em índice funcional (a unaccent() original é STABLE e não pode);
 * - índice da rota por cidade normalizada, usado pelo motor de cotação;
 * - e-mail único sem diferenciar caixa.
 *
 * Em outros drivers (o smoke test em SQLite) a migration não faz nada.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::statement('CREATE EXTENSION IF NOT EXISTS unaccent');

        // Em banco gerenciado a extensão pode já existir em outro schema
        // (Supabase usa "extensions"): a função aponta para onde ela está.
        $schema = DB::selectOne(
            "SELECT n.nspname AS schema FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'unaccent'"
        )->schema;
        $q = '"'.str_replace('"', '""', $schema).'"';

        DB::statement(<<<SQL
            CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
            AS \$\$ SELECT {$q}.unaccent('{$q}.unaccent', \$1) \$\$
            LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
        SQL);

        DB::statement(
            'CREATE INDEX freight_table_routes_destination_key_index '
            .'ON freight_table_routes (destination_uf, lower(immutable_unaccent(destination_city)))'
        );
        DB::statement('CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email))');
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::statement('DROP INDEX IF EXISTS users_email_lower_unique');
        DB::statement('DROP INDEX IF EXISTS freight_table_routes_destination_key_index');
        DB::statement('DROP FUNCTION IF EXISTS immutable_unaccent(text)');
        DB::statement('DROP EXTENSION IF EXISTS unaccent');
    }
};
