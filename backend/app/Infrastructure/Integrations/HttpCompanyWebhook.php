<?php

namespace App\Infrastructure\Integrations;

use App\Domain\Entities\SupportSettings;
use App\Domain\Services\CompanyWebhook;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * POST JSON para o sistema da empresa, assinado com HMAC-SHA256 do corpo:
 *
 *   X-InterlinkedLog-Event:     contrato.criado
 *   X-InterlinkedLog-Delivery:  uuid da entrega (para deduplicar do lado de lá)
 *   X-InterlinkedLog-Signature: sha256=<hex do HMAC do corpo com o segredo>
 */
class HttpCompanyWebhook implements CompanyWebhook
{
    public function __construct(private OutboundUrlGuard $guard) {}

    public function send(SupportSettings $settings, string $event, array $payload): int
    {
        // Confere de novo na hora do envio: a URL foi validada ao salvar, mas
        // o DNS dela pode ter mudado desde então.
        $target = $settings->webhookConfigured() ? $this->guard->resolve($settings->webhookUrl) : null;
        if ($target === null) {
            return 0;
        }
        $ip = str_contains($target['ip'], ':') ? "[{$target['ip']}]" : $target['ip'];

        $body = json_encode([
            'evento' => $event,
            'empresa_id' => $settings->companyId,
            'enviado_em' => now()->toIso8601String(),
            'dados' => $payload,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        try {
            $response = Http::timeout(10)
                ->withOptions([
                    // Redirecionamento poderia levar a um endereço interno.
                    'allow_redirects' => false,
                    'curl' => [CURLOPT_RESOLVE => ["{$target['host']}:{$target['port']}:{$ip}"]],
                ])
                ->withHeaders([
                    'X-InterlinkedLog-Event' => $event,
                    'X-InterlinkedLog-Delivery' => (string) Str::uuid(),
                    'X-InterlinkedLog-Signature' => 'sha256='.hash_hmac('sha256', $body, (string) $settings->webhookSecret),
                ])
                ->withBody($body, 'application/json')
                ->post($settings->webhookUrl);
        } catch (ConnectionException) {
            return 0;
        } catch (\Throwable $e) {
            // Qualquer outra falha no envio é do webhook, não da operação que
            // gerou o evento: com fila síncrona, deixar subir derrubaria a
            // contratação. O job tenta de novo.
            Log::warning('Webhook da empresa: falha no envio', ['company' => $settings->companyId, 'error' => $e->getMessage()]);

            return 0;
        }

        return $response->status();
    }
}
