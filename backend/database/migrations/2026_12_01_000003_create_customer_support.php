<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Atendimento com IA dentro da plataforma.
 *
 * O usuário conversa com o assistente no próprio InterlinkedLog (chat), que
 * consulta os dados da empresa dele. Quando a IA não resolve, a conversa vai
 * para o administrador da empresa. Empresas com sistema próprio (ERP/CRM)
 * recebem os eventos do frete por webhook — a integração sistêmica.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            $table->string('webhook_url', 500)->nullable();
            // Criptografado pelo cast do model (APP_KEY), como as credenciais
            // de transportadora.
            $table->text('webhook_secret')->nullable();
        });

        Schema::create('support_conversations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('company_id')->constrained()->cascadeOnDelete();
            // Quem abriu o chat. Usuário excluído: a conversa fica no histórico.
            $table->foreignUuid('user_id')->nullable()->constrained()->nullOnDelete();
            // ia | humano | encerrada
            $table->string('status', 20)->default('ia');
            // Há mensagem esperando a resposta da IA (a tela mostra
            // "digitando..." e consulta de novo). Derivado de needs_reply das
            // mensagens; guardado aqui para a consulta da tela ser barata.
            $table->boolean('awaiting_reply')->default(false);
            $table->datetime('last_message_at')->nullable();
            $table->datetime('created_at')->nullable();
            $table->datetime('updated_at')->nullable();

            $table->index(['company_id', 'status']);
            $table->index(['company_id', 'user_id', 'status']);
        });

        Schema::create('support_messages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('conversation_id')->constrained('support_conversations')->cascadeOnDelete();
            $table->foreignUuid('company_id')->constrained()->cascadeOnDelete();
            // usuario | assistente | atendente
            $table->string('author', 20);
            $table->text('body');
            // Mensagem do usuário que foi para a IA e ainda não teve a resposta
            // tratada. É o que impede responder duas vezes a mesma mensagem
            // (job repetido) e o que mantém o "digitando..." certo quando duas
            // respostas terminam fora de ordem.
            $table->boolean('needs_reply')->default(false);
            $table->datetime('created_at')->nullable();

            $table->index(['conversation_id', 'created_at']);
        });

        // Transcrição da conversa com o modelo, como foi enviada: chamadas de
        // ferramenta e resultados. Só cresce, e é reenviada a cada turno.
        Schema::create('support_ai_turns', function (Blueprint $table) {
            $table->id();
            $table->foreignUuid('conversation_id')->constrained('support_conversations')->cascadeOnDelete();
            $table->string('role', 10);
            $table->json('content');
            $table->datetime('created_at')->nullable();

            // Cada resposta lê as últimas linhas da conversa (o PostgreSQL não
            // indexa chave estrangeira sozinho).
            $table->index(['conversation_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('support_ai_turns');
        Schema::dropIfExists('support_messages');
        Schema::dropIfExists('support_conversations');

        Schema::table('companies', function (Blueprint $table) {
            $table->dropColumn(['webhook_url', 'webhook_secret']);
        });
    }
};
