<?php

use App\Infrastructure\Persistence\CarrierRegistryConsolidator;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Cadastro único de transportadoras.
 *
 * A tabela carriers já era global (sem company_id desde 2026_08_24), mas nada
 * impedia a mesma transportadora de entrar duas vezes — "Braspress" e
 * "BRASPRESS", ou a matriz e uma filial. Esta migration:
 *
 * - acrescenta a razão social e a chave do nome normalizado;
 * - guarda à parte o CNPJ antigo inválido (o backend aceitava qualquer
 *   texto): ele não serve de identidade e não pode fundir empresas;
 * - unifica as duplicatas que já existirem (CarrierRegistryConsolidator);
 * - cria os índices que impedem duplicata nova: raiz de CNPJ única e, para
 *   cadastro ainda sem CNPJ, nome único;
 * - troca o ON DELETE CASCADE das referências a carriers por RESTRICT: o
 *   cadastro é de todas as empresas, e excluí-lo não pode apagar tabelas e
 *   contratos de ninguém.
 */
return new class extends Migration
{
    private array $references = ['freight_tables', 'quotation_results', 'contracts', 'carrier_credentials'];

    public function up(): void
    {
        Schema::table('carriers', function (Blueprint $table) {
            $table->string('legal_name')->nullable()->after('name');
            $table->string('name_key')->nullable()->after('legal_name');
            $table->string('legacy_cnpj', 30)->nullable()->after('cnpj');
        });

        foreach ($this->references as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->dropForeign(['carrier_id']);
                $t->foreign('carrier_id')->references('id')->on('carriers')->restrictOnDelete();
            });
        }

        $consolidator = new CarrierRegistryConsolidator;
        $consolidator->run();

        Schema::table('carriers', function (Blueprint $table) {
            $table->string('name_key')->nullable(false)->change();
            $table->index('name_key');
        });

        $consolidator->addConstraints();
    }

    public function down(): void
    {
        (new CarrierRegistryConsolidator)->dropConstraints();

        foreach ($this->references as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->dropForeign(['carrier_id']);
                $t->foreign('carrier_id')->references('id')->on('carriers')->cascadeOnDelete();
            });
        }

        Schema::table('carriers', function (Blueprint $table) {
            $table->dropIndex(['name_key']);
            $table->dropColumn(['legal_name', 'name_key', 'legacy_cnpj']);
        });
    }
};
