<?php

namespace App\Providers;

use App\Domain\Repositories\AppNotificationRepository;
use App\Domain\Repositories\AuditLogRepository;
use App\Domain\Repositories\CarrierCredentialRepository;
use App\Domain\Repositories\CarrierInvoiceRepository;
use App\Domain\Repositories\CarrierRepository;
use App\Domain\Repositories\CompanyRepository;
use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\FiscalDocumentRepository;
use App\Domain\Repositories\FreightTableRepository;
use App\Domain\Repositories\NotificationPreferencesRepository;
use App\Domain\Repositories\QuotationGatewayAttemptRepository;
use App\Domain\Repositories\QuotationRepository;
use App\Domain\Repositories\SupportConversationRepository;
use App\Domain\Repositories\SupportSettingsRepository;
use App\Domain\Repositories\SystemLogRepository;
use App\Domain\Repositories\TrackingEventRepository;
use App\Domain\Repositories\TrackingWebhookTokenRepository;
use App\Domain\Repositories\UserRepository;
use App\Domain\Services\AssistantDiagnostics;
use App\Domain\Services\AuthService;
use App\Domain\Services\CepLookupService;
use App\Domain\Services\ChatCompletionClient;
use App\Domain\Services\CnpjLookupService;
use App\Domain\Services\CompanyWebhook;
use App\Domain\Services\FreightBenchmarkService;
use App\Domain\Services\QuotationEngineService;
use App\Domain\Services\ReportService;
use App\Domain\Services\SupportAssistant;
use App\Domain\Services\TenantContext;
use App\Domain\Services\TransactionManager;
use App\Http\Controllers\Api\CarrierController;
use App\Http\Controllers\Api\CarrierCredentialController;
use App\Infrastructure\Gateways\BraspressGateway;
use App\Infrastructure\Gateways\JadlogGateway;
use App\Infrastructure\Gateways\JadlogTrackingGateway;
use App\Infrastructure\Gateways\JamefGateway;
use App\Infrastructure\Gateways\LoggiGateway;
use App\Infrastructure\Gateways\RodonavesGateway;
use App\Infrastructure\Integrations\CompanyEventPublisher;
use App\Infrastructure\Integrations\HttpCompanyWebhook;
use App\Infrastructure\Integrations\OutboundUrlGuard;
use App\Infrastructure\Repositories\Eloquent\EloquentAppNotificationRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentAuditLogRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentCarrierCredentialRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentCarrierInvoiceRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentCarrierRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentCompanyRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentContractRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentFiscalDocumentRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentFreightTableRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentNotificationPreferencesRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentQuotationGatewayAttemptRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentQuotationRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentSupportConversationRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentSupportSettingsRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentSystemLogRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentTrackingEventRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentTrackingWebhookTokenRepository;
use App\Infrastructure\Repositories\Eloquent\EloquentUserRepository;
use App\Infrastructure\Services\BrasilApiCnpjLookupService;
use App\Infrastructure\Services\ContractFreightBenchmark;
use App\Infrastructure\Services\DatabaseTransactionManager;
use App\Infrastructure\Services\QuotationEngine;
use App\Infrastructure\Services\ReportGenerator;
use App\Infrastructure\Services\TokenAuthService;
use App\Infrastructure\Services\ViaCepLookupService;
use App\Infrastructure\Support\FailoverOpenAiClient;
use App\Infrastructure\Support\LlmDiagnostics;
use App\Infrastructure\Support\OpenAiCompatibleAssistant;
use App\Infrastructure\Support\OpenAiCompatibleClient;
use App\Infrastructure\Support\RuleBasedSupportAssistant;
use App\Infrastructure\Tenancy\RuntimeTenantContext;
use App\Models\Contract as ContractModel;
use App\Models\TrackingEvent as TrackingEventModel;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(TenantContext::class, RuntimeTenantContext::class);

        $this->app->singleton(UserRepository::class, EloquentUserRepository::class);
        $this->app->singleton(CompanyRepository::class, EloquentCompanyRepository::class);
        $this->app->singleton(CarrierRepository::class, EloquentCarrierRepository::class);
        $this->app->singleton(CarrierCredentialRepository::class, EloquentCarrierCredentialRepository::class);
        $this->app->singleton(CarrierInvoiceRepository::class, EloquentCarrierInvoiceRepository::class);
        $this->app->singleton(FreightTableRepository::class, EloquentFreightTableRepository::class);
        $this->app->singleton(FiscalDocumentRepository::class, EloquentFiscalDocumentRepository::class);
        $this->app->singleton(QuotationRepository::class, EloquentQuotationRepository::class);
        $this->app->singleton(QuotationGatewayAttemptRepository::class, EloquentQuotationGatewayAttemptRepository::class);
        $this->app->singleton(ContractRepository::class, EloquentContractRepository::class);
        $this->app->singleton(TrackingEventRepository::class, EloquentTrackingEventRepository::class);
        $this->app->singleton(TrackingWebhookTokenRepository::class, EloquentTrackingWebhookTokenRepository::class);
        $this->app->singleton(AuditLogRepository::class, EloquentAuditLogRepository::class);
        $this->app->singleton(AppNotificationRepository::class, EloquentAppNotificationRepository::class);
        $this->app->singleton(NotificationPreferencesRepository::class, EloquentNotificationPreferencesRepository::class);
        $this->app->singleton(SystemLogRepository::class, EloquentSystemLogRepository::class);
        $this->app->singleton(AuthService::class, TokenAuthService::class);
        $this->app->singleton(QuotationEngineService::class, QuotationEngine::class);

        // Gateways de cotação ao vivo. Adicionar transportadora nova é
        // acrescentar um adaptador a esta lista.
        $this->app->tag([
            BraspressGateway::class,
            LoggiGateway::class,
            JadlogGateway::class,
            JamefGateway::class,
            RodonavesGateway::class,
        ], 'carrier.gateways');

        // Rastreio é porta separada: nem toda transportadora que cota rastreia.
        $this->app->tag([JadlogTrackingGateway::class], 'tracking.gateways');

        // Os dois controllers recebem a lista de gateways: um para validar os
        // segredos exigidos, outro para dizer quais transportadoras oferecem
        // integração.
        foreach ([CarrierCredentialController::class, CarrierController::class] as $controller) {
            $this->app->when($controller)
                ->needs('$gateways')
                ->give(fn ($app) => $app->tagged('carrier.gateways'));
        }

        $this->app->singleton(CepLookupService::class, ViaCepLookupService::class);
        $this->app->singleton(CnpjLookupService::class, BrasilApiCnpjLookupService::class);
        $this->app->singleton(TransactionManager::class, DatabaseTransactionManager::class);
        $this->app->singleton(ReportService::class, ReportGenerator::class);
        $this->app->singleton(FreightBenchmarkService::class, ContractFreightBenchmark::class);

        // Atendimento ao cliente.
        $this->app->singleton(SupportSettingsRepository::class, EloquentSupportSettingsRepository::class);
        $this->app->singleton(SupportConversationRepository::class, EloquentSupportConversationRepository::class);
        $this->app->singleton(CompanyWebhook::class, HttpCompanyWebhook::class);
        $this->app->singleton(OutboundUrlGuard::class, fn () => new OutboundUrlGuard);

        $this->app->bind(ChatCompletionClient::class, function () {
            $clients = [new OpenAiCompatibleClient(
                provider: (string) config('services.llm.provider'),
                apiKey: config('services.llm.api_key'),
                model: config('services.llm.model'),
                baseUrl: config('services.llm.base_url'),
                timeout: (float) config('services.llm.timeout'),
                appUrl: (string) config('app.url'),
            )];

            $fallbackProvider = (string) config('services.llm.fallback_provider');
            $fallbackKey = (string) config('services.llm.fallback_api_key');
            if ($fallbackProvider !== '' && $fallbackKey !== '') {
                $clients[] = new OpenAiCompatibleClient(
                    provider: $fallbackProvider,
                    apiKey: $fallbackKey,
                    model: config('services.llm.fallback_model'),
                    baseUrl: config('services.llm.fallback_base_url'),
                    timeout: (float) config('services.llm.timeout'),
                    appUrl: (string) config('app.url'),
                );
            }

            return new FailoverOpenAiClient($clients);
        });
        $this->app->bind(AssistantDiagnostics::class, LlmDiagnostics::class);
        $this->app->when(OpenAiCompatibleAssistant::class)
            ->needs('$companyCallsPerHour')
            ->give(fn () => (int) config('services.llm.company_calls_per_hour'));

        // Com chave de IA, responde o modelo (com reserva, se configurada);
        // sem chave, as regras. As duas usam a mesma SupportToolbox, e a IA cai
        // nas regras se todos os provedores falharem.
        $this->app->bind(SupportAssistant::class, fn ($app) => $app->make(ChatCompletionClient::class)->configured()
            ? $app->make(OpenAiCompatibleAssistant::class)
            : $app->make(RuleBasedSupportAssistant::class));
    }

    public function boot(): void
    {
        // As chaves são uuid nativo no PostgreSQL. Id malformado na URL vira
        // 404 já no roteador, sem chegar ao banco — lá a conversão falharia
        // (SQLSTATE 22P02) e abortaria a transação corrente.
        $uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
        Route::patterns([
            'id' => $uuid,
            'carrierId' => $uuid,
            'contractId' => $uuid,
            'eventId' => $uuid,
            // Parâmetros gerados pelo apiResource.
            'user' => $uuid,
            'company' => $uuid,
            'carrier' => $uuid,
            'freight_table' => $uuid,
        ]);

        RateLimiter::for('login', function (Request $request) {
            return Limit::perMinute(5)->by($request->ip());
        });

        // O throttle roda antes do auth.token (prioridade de middleware do
        // Laravel), então ainda não há usuário: o limite é por sessão (token)
        // e, mais largo, por IP. Só por IP, quem está atrás do mesmo endereço
        // (escritório, proxy) dividiria 60 requisições por minuto.
        RateLimiter::for('api', fn (Request $request) => [
            Limit::perMinute(60)->by('token:'.sha1((string) ($request->bearerToken() ?? $request->ip()))),
            Limit::perMinute(600)->by('ip:'.$request->ip()),
        ]);

        // Integração sistêmica: contratação e rastreio viram eventos para o
        // webhook da empresa, qualquer que seja o caminho que os criou.
        ContractModel::created(fn (ContractModel $c) => app(CompanyEventPublisher::class)->contractCreated($c));
        TrackingEventModel::created(fn (TrackingEventModel $e) => app(CompanyEventPublisher::class)->trackingEventCreated($e));
    }
}
