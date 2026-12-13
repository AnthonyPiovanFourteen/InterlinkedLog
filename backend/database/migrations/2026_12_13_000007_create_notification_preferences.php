<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Preferências de notificação por empresa: uma linha por empresa, com os
 * canais (sino e e-mail) ligados por tipo. Sem linha, tudo fica ligado.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('notification_preferences', function (Blueprint $table) {
            $table->uuid('company_id')->primary();
            $table->foreign('company_id')->references('id')->on('companies')->cascadeOnDelete();

            foreach (['tracking', 'delivery', 'delay', 'pod'] as $type) {
                $table->boolean($type.'_in_app')->default(true);
                $table->boolean($type.'_email')->default(true);
            }

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('notification_preferences');
    }
};
