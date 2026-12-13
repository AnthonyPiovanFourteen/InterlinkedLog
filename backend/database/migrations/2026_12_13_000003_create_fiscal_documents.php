<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fiscal_documents', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('company_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('contract_id')->nullable()->constrained()->nullOnDelete();
            $table->string('type', 3); // NFE | CTE
            $table->string('access_key', 44);
            $table->string('series', 10)->nullable();
            $table->string('number', 20)->nullable();
            $table->dateTime('issued_at')->nullable();
            $table->string('status', 20)->default('DESCONHECIDA');
            $table->string('issuer_cnpj', 18)->nullable();
            $table->string('issuer_name')->nullable();
            $table->string('recipient_cnpj', 18)->nullable();
            $table->string('recipient_name')->nullable();
            $table->decimal('total_value', 12, 2)->nullable();
            $table->decimal('weight', 10, 3)->nullable();
            $table->decimal('volume', 10, 4)->nullable();
            $table->integer('item_count')->nullable();
            $table->json('nfe_keys')->nullable();
            $table->string('xml_path')->nullable();
            $table->string('xml_name')->nullable();
            $table->text('notes')->nullable();
            $table->foreignUuid('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['company_id', 'type', 'access_key']);
            $table->index(['company_id', 'type']);
            $table->index(['company_id', 'issued_at']);
            $table->index(['company_id', 'contract_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fiscal_documents');
    }
};
