<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('carrier_invoices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('company_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('carrier_id')->constrained()->cascadeOnDelete();
            $table->string('carrier_name');
            $table->string('invoice_number', 60);
            $table->string('series', 20)->default('');
            $table->date('issued_at');
            $table->date('due_date');
            $table->date('original_due_date');
            $table->decimal('charged_total', 12, 2)->default(0);
            $table->decimal('calculated_total', 12, 2)->default(0);
            $table->decimal('approved_total', 12, 2)->default(0);
            $table->decimal('paid_total', 12, 2)->default(0);
            $table->string('status', 30)->default('RECEBIDA');
            $table->string('payment_method', 30)->nullable();
            $table->text('notes')->nullable();
            $table->text('status_reason')->nullable();
            $table->string('attachment_path')->nullable();
            $table->string('attachment_name')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->foreignUuid('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('paid_at')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->timestamps();

            // A mesma fatura (transportadora + número + série) não pode ser
            // lançada duas vezes na mesma empresa.
            $table->unique(['company_id', 'carrier_id', 'invoice_number', 'series']);
            $table->index(['company_id', 'status']);
            $table->index(['company_id', 'due_date']);
        });

        Schema::create('carrier_invoice_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('carrier_invoice_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('contract_id')->constrained()->cascadeOnDelete();
            $table->string('nf_number', 20);
            $table->string('cte_number')->nullable();
            $table->decimal('calculated_value', 12, 2);
            $table->decimal('charged_value', 12, 2);
            $table->decimal('approved_value', 12, 2);
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->unique(['carrier_invoice_id', 'contract_id']);
        });

        Schema::create('carrier_invoice_payments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('carrier_invoice_id')->constrained()->cascadeOnDelete();
            $table->date('paid_at');
            $table->decimal('amount', 12, 2);
            $table->string('method', 30);
            $table->string('reference', 100)->nullable();
            $table->text('notes')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['carrier_invoice_id', 'paid_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('carrier_invoice_payments');
        Schema::dropIfExists('carrier_invoice_items');
        Schema::dropIfExists('carrier_invoices');
    }
};
