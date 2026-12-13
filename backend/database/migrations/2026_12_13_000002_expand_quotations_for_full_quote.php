<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quotations', function (Blueprint $table) {
            $table->string('quote_number', 30)->nullable()->after('id');
            $table->date('collection_date')->nullable()->after('destination_state');
            $table->string('modal', 10)->nullable()->after('collection_date');
            $table->string('operation_type', 20)->nullable()->after('modal');
            $table->string('freight_condition', 3)->nullable()->after('operation_type');

            $table->string('origin_street')->nullable()->after('origin_city');
            $table->string('origin_number', 20)->nullable()->after('origin_street');
            $table->string('origin_complement')->nullable()->after('origin_number');
            $table->string('origin_district')->nullable()->after('origin_complement');
            $table->string('destination_street')->nullable()->after('destination_state');
            $table->string('destination_number', 20)->nullable()->after('destination_street');
            $table->string('destination_complement')->nullable()->after('destination_number');
            $table->string('destination_district')->nullable()->after('destination_complement');

            $table->decimal('cubage_factor', 8, 2)->default(300)->after('cargo_value');
            $table->decimal('cubage_weight', 10, 2)->nullable()->after('cubage_factor');
            $table->decimal('billable_weight', 10, 2)->nullable()->after('cubage_weight');

            // Nullable para as cotações antigas; novas sempre recebem um.
            $table->unique(['company_id', 'quote_number']);
        });

        Schema::create('quotation_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('quotation_id')->constrained()->cascadeOnDelete();
            $table->string('description');
            $table->string('product_code')->nullable();
            $table->string('product_class')->nullable();
            $table->decimal('quantity', 10, 3)->default(1);
            $table->decimal('unit_value', 12, 2)->default(0);
            $table->decimal('weight', 10, 3)->default(0);
            $table->decimal('volume', 10, 4)->default(0);
            $table->decimal('width', 8, 3)->nullable();
            $table->decimal('height', 8, 3)->nullable();
            $table->decimal('depth', 8, 3)->nullable();
            $table->decimal('cubage_weight', 10, 3)->default(0);
            $table->text('notes')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('quotation_items');

        Schema::table('quotations', function (Blueprint $table) {
            $table->dropUnique(['company_id', 'quote_number']);
            $table->dropColumn([
                'quote_number',
                'collection_date',
                'modal',
                'operation_type',
                'freight_condition',
                'origin_street',
                'origin_number',
                'origin_complement',
                'origin_district',
                'destination_street',
                'destination_number',
                'destination_complement',
                'destination_district',
                'cubage_factor',
                'cubage_weight',
                'billable_weight',
            ]);
        });
    }
};
