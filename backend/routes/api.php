<?php

use App\Http\Controllers\Api\AuditLogController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CarrierController;
use App\Http\Controllers\Api\CarrierCredentialController;
use App\Http\Controllers\Api\CarrierInvoiceController;
use App\Http\Controllers\Api\CompanyController;
use App\Http\Controllers\Api\CompanySettingsController;
use App\Http\Controllers\Api\ContractController;
use App\Http\Controllers\Api\FiscalDocumentController;
use App\Http\Controllers\Api\FreightTableController;
use App\Http\Controllers\Api\NotificationController;
use App\Http\Controllers\Api\NotificationSettingsController;
use App\Http\Controllers\Api\QuotationController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\SupportController;
use App\Http\Controllers\Api\SupportSettingsController;
use App\Http\Controllers\Api\SystemLogController;
use App\Http\Controllers\Api\TrackingController;
use App\Http\Controllers\Api\TrackingWebhookController;
use App\Http\Controllers\Api\UserController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {

    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:login');

    // Público, autenticado por X-Webhook-Token (hash por empresa). O token é
    // gerado por um admin e só aparece uma vez.
    Route::post('tracking/webhook', [TrackingWebhookController::class, 'receive'])
        ->middleware('throttle:120,1');

    Route::middleware(['auth.token', 'tenant', 'throttle:api'])->group(function () {
        Route::post('logout', [AuthController::class, 'logout']);
        Route::get('me', [AuthController::class, 'me']);

        Route::apiResource('users', UserController::class);
        Route::apiResource('companies', CompanyController::class)->only(['show']);
        // Antes de cadastrar: já está no cadastro único? Se não, dados da Receita.
        Route::get('carriers/lookup', [CarrierController::class, 'lookup']);
        Route::apiResource('carriers', CarrierController::class);
        Route::get('carrier-credentials/gateways', [CarrierCredentialController::class, 'gateways']);
        Route::get('carrier-credentials', [CarrierCredentialController::class, 'index']);
        Route::post('carrier-credentials', [CarrierCredentialController::class, 'store']);
        Route::patch('carrier-credentials/{id}', [CarrierCredentialController::class, 'update']);
        Route::delete('carrier-credentials/{id}', [CarrierCredentialController::class, 'destroy']);

        Route::apiResource('freight-tables', FreightTableController::class);

        Route::get('quotations', [QuotationController::class, 'index']);
        Route::post('quotations', [QuotationController::class, 'store']);
        Route::get('quotations/{id}', [QuotationController::class, 'show']);
        Route::post('quotations/{id}/cancel', [QuotationController::class, 'cancel']);
        Route::post('quotations/parse-xml', [QuotationController::class, 'parseXml']);

        Route::get('contracts', [ContractController::class, 'index']);
        Route::post('contracts', [ContractController::class, 'store']);
        Route::get('contracts/{id}/pdf', [ContractController::class, 'pdf']);
        Route::get('contracts/{id}', [ContractController::class, 'show']);
        Route::post('contracts/{id}/cancel', [ContractController::class, 'cancel']);
        Route::patch('contracts/{id}/cte', [ContractController::class, 'updateCte']);

        // Contas a pagar de frete: a fatura da transportadora vinculada aos
        // contratos. O resumo vem antes de {id} para não ser capturado como id.
        Route::get('carrier-invoices/summary', [CarrierInvoiceController::class, 'summary']);
        Route::get('carrier-invoices', [CarrierInvoiceController::class, 'index']);
        Route::post('carrier-invoices', [CarrierInvoiceController::class, 'store']);
        Route::get('carrier-invoices/{id}', [CarrierInvoiceController::class, 'show']);
        Route::put('carrier-invoices/{id}', [CarrierInvoiceController::class, 'update']);
        Route::post('carrier-invoices/{id}/approve', [CarrierInvoiceController::class, 'approve']);
        Route::post('carrier-invoices/{id}/pay', [CarrierInvoiceController::class, 'pay']);
        Route::post('carrier-invoices/{id}/dispute', [CarrierInvoiceController::class, 'dispute']);
        Route::post('carrier-invoices/{id}/cancel', [CarrierInvoiceController::class, 'cancel']);
        Route::post('carrier-invoices/{id}/attachment', [CarrierInvoiceController::class, 'uploadAttachment']);
        Route::get('carrier-invoices/{id}/attachment', [CarrierInvoiceController::class, 'downloadAttachment']);

        // Documentos fiscais recebidos: NF-e/CT-e autorizados, sem emissão.
        Route::get('fiscal-documents', [FiscalDocumentController::class, 'index']);
        Route::post('fiscal-documents', [FiscalDocumentController::class, 'store']);
        Route::get('fiscal-documents/{id}', [FiscalDocumentController::class, 'show']);
        Route::patch('fiscal-documents/{id}/contract', [FiscalDocumentController::class, 'link']);
        Route::get('fiscal-documents/{id}/xml', [FiscalDocumentController::class, 'download']);

        Route::get('company/settings', [CompanySettingsController::class, 'show']);
        Route::put('company/settings', [CompanySettingsController::class, 'update']);

        Route::get('notifications', [NotificationController::class, 'index']);
        Route::get('notifications/settings', [NotificationSettingsController::class, 'show']);
        Route::put('notifications/settings', [NotificationSettingsController::class, 'update']);
        Route::get('notifications/unread-count', [NotificationController::class, 'unreadCount']);
        Route::patch('notifications/{id}/read', [NotificationController::class, 'markRead']);
        Route::post('notifications/read-all', [NotificationController::class, 'markAllRead']);

        Route::get('tracking', [TrackingController::class, 'index']);
        Route::post('tracking/import', [TrackingController::class, 'import']);
        Route::get('tracking/{contractId}', [TrackingController::class, 'show']);
        Route::post('tracking/{contractId}/events', [TrackingController::class, 'store']);
        Route::patch('tracking/{contractId}/events/{eventId}', [TrackingController::class, 'annotate']);
        Route::post('tracking/{contractId}/pod', [TrackingController::class, 'uploadPod']);
        Route::get('tracking/{contractId}/pod', [TrackingController::class, 'downloadPod']);
        Route::post('tracking/webhook-token', [TrackingWebhookController::class, 'generateToken']);

        Route::get('reports/dashboard', [ReportController::class, 'dashboard']);
        Route::get('reports/detailed', [ReportController::class, 'detailed']);

        Route::get('carriers/{carrierId}/performance', [ReportController::class, 'carrierPerformance']);

        Route::get('audit-logs', [AuditLogController::class, 'index']);
        Route::post('audit-logs', [AuditLogController::class, 'store']);

        Route::get('system-logs', [SystemLogController::class, 'index']);
        Route::post('system-logs', [SystemLogController::class, 'store']);

        // Atendimento: chat com IA dentro da plataforma (o administrador
        // responde quando a IA passa a conversa) e webhook para o sistema da
        // empresa (integração sistêmica).
        Route::get('support/chat', [SupportController::class, 'current']);
        Route::post('support/chat', [SupportController::class, 'send']);
        Route::post('support/chat/new', [SupportController::class, 'startOver']);
        Route::get('support/conversations', [SupportController::class, 'index']);
        Route::get('support/conversations/{id}', [SupportController::class, 'show']);
        Route::patch('support/conversations/{id}', [SupportController::class, 'update']);
        Route::post('support/conversations/{id}/reply', [SupportController::class, 'reply']);
        Route::get('support/settings', [SupportSettingsController::class, 'show']);
        Route::put('support/settings', [SupportSettingsController::class, 'update']);
        Route::post('support/settings/webhook-test', [SupportSettingsController::class, 'testWebhook']);
        Route::post('support/settings/ai-test', [SupportSettingsController::class, 'testAssistant']);
    });
});
