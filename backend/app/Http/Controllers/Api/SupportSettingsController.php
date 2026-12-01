<?php

namespace App\Http\Controllers\Api;

use App\Domain\Entities\Role;
use App\Domain\Entities\SupportSettings;
use App\Domain\Repositories\SupportSettingsRepository;
use App\Domain\Services\AssistantDiagnostics;
use App\Domain\Services\CompanyWebhook;
use App\Infrastructure\Integrations\OutboundUrlGuard;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;

/**
 * Configuração do atendimento: qual IA responde o chat (definida no servidor,
 * pela LLM_API_KEY) e o webhook para o sistema da empresa. O segredo do
 * webhook só aparece inteiro uma vez, ao ser gerado.
 */
class SupportSettingsController extends Controller
{
    public function __construct(
        private SupportSettingsRepository $settings,
        private CompanyWebhook $webhook,
        private OutboundUrlGuard $urlGuard,
        private AssistantDiagnostics $assistant,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $settings = $this->settings->findByCompany($request->attributes->get('company_id'));
        if (! $settings) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        return response()->json(['data' => $this->present($settings, $this->isAdmin($request))]);
    }

    public function update(Request $request): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        $current = $this->settings->findByCompany($request->attributes->get('company_id'));
        if (! $current) {
            return response()->json(['message' => 'Empresa não encontrada'], 404);
        }

        $validator = Validator::make($request->all(), [
            'webhook_url' => [
                'nullable', 'url:https,http', 'max:500',
                function (string $attribute, mixed $value, \Closure $fail) {
                    if ($value && $this->urlGuard->resolve((string) $value) === null) {
                        $fail('A URL do webhook precisa ser um endereço público (HTTPS em produção); endereços internos não são aceitos.');
                    }
                },
            ],
            'regenerate_webhook_secret' => 'sometimes|boolean',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $secret = $current->webhookSecret;
        $newSecret = null;
        $url = $request->has('webhook_url') ? ($request->input('webhook_url') ?: null) : $current->webhookUrl;
        if ($url && (! $secret || $request->boolean('regenerate_webhook_secret'))) {
            $secret = $newSecret = 'whsec_'.bin2hex(random_bytes(24));
        }

        $updated = new SupportSettings(
            companyId: $current->companyId,
            companyName: $current->companyName,
            companyCnpj: $current->companyCnpj,
            webhookUrl: $url,
            webhookSecret: $url ? $secret : null,
        );
        $this->settings->save($updated);

        $data = $this->present($updated, true);
        if ($newSecret) {
            $data['webhook']['secret'] = $newSecret;
        }

        return response()->json(['data' => $data]);
    }

    /** Dispara um evento "ping" para o webhook, para a empresa conferir a assinatura. */
    public function testWebhook(Request $request): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        $settings = $this->settings->findByCompany($request->attributes->get('company_id'));
        if (! $settings || ! $settings->webhookConfigured()) {
            return response()->json(['message' => 'Configure a URL do webhook antes de testar'], 422);
        }

        $status = $this->webhook->send($settings, 'ping', ['mensagem' => 'Teste de integração do InterlinkedLog']);

        return response()->json(['data' => [
            'status' => $status,
            'ok' => $status >= 200 && $status < 300,
        ]]);
    }

    /** Uma chamada curta ao provedor: confere chave, modelo e suporte a ferramentas. */
    public function testAssistant(Request $request): JsonResponse
    {
        if (! $this->isAdmin($request)) {
            return response()->json(['message' => 'Acesso restrito a administradores'], 403);
        }

        $key = 'ai-test:'.$request->attributes->get('company_id');
        if (RateLimiter::tooManyAttempts($key, 5)) {
            return response()->json(['message' => 'Aguarde '.RateLimiter::availableIn($key).' segundos para testar de novo.'], 429);
        }
        RateLimiter::hit($key, 60);

        return response()->json(['data' => array_merge($this->assistant->describe(), $this->assistant->test())]);
    }

    private function isAdmin(Request $request): bool
    {
        return $request->attributes->get('user_role') === Role::ADMIN;
    }

    private function present(SupportSettings $s, bool $admin): array
    {
        return [
            'assistant' => $this->assistant->describe(),
            'webhook' => [
                'url' => $admin ? $s->webhookUrl : null,
                'configured' => $s->webhookConfigured(),
                'secret' => $admin && $s->webhookSecret ? substr($s->webhookSecret, 0, 10).'…' : null,
                'events' => ['contrato.criado', 'rastreio.atualizado'],
            ],
        ];
    }
}
