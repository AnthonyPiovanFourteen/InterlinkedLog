<?php

namespace App\Infrastructure\Services;

use App\Domain\Entities\Cnpj;
use App\Domain\Exceptions\CnpjLookupUnavailableException;
use App\Domain\Services\CnpjLookupService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * BrasilAPI (espelho público da base de CNPJ da Receita). Sem chave, com
 * limite de uso: o resultado fica 30 dias em cache, como o CEP.
 */
class BrasilApiCnpjLookupService implements CnpjLookupService
{
    public function lookup(string $cnpj): ?array
    {
        $value = Cnpj::normalize($cnpj);

        return Cache::remember("cnpj_lookup:{$value}", now()->addDays(30), function () use ($value) {
            try {
                $response = Http::timeout(5)->acceptJson()->get("https://brasilapi.com.br/api/cnpj/v1/{$value}");
            } catch (ConnectionException) {
                // Timeout, DNS, TLS: para quem consulta, é o serviço fora do ar.
                throw new CnpjLookupUnavailableException;
            }

            // 404: o CNPJ não existe. 400: formato que a base não reconhece.
            if (in_array($response->status(), [400, 404], true)) {
                return null;
            }
            if ($response->failed()) {
                throw new CnpjLookupUnavailableException;
            }

            $data = $response->json();
            if (! is_array($data) || empty($data['razao_social'])) {
                return null;
            }

            $legalName = $this->title((string) $data['razao_social']);
            $tradeName = $this->title((string) ($data['nome_fantasia'] ?? ''));

            return [
                'cnpj' => Cnpj::format($value),
                'legal_name' => $legalName,
                'trade_name' => $tradeName !== '' ? $tradeName : $legalName,
                'city' => $this->title((string) ($data['municipio'] ?? '')),
                'uf' => strtoupper((string) ($data['uf'] ?? '')),
                'phone' => $this->phone((string) ($data['ddd_telefone_1'] ?? '')),
                'email' => mb_strtolower((string) ($data['email'] ?? '')),
                'situation' => (string) ($data['descricao_situacao_cadastral'] ?? ''),
            ];
        });
    }

    /** A Receita devolve tudo em maiúsculas; o cadastro guarda como se escreve. */
    private function title(string $text): string
    {
        $text = mb_convert_case(mb_strtolower(trim($text)), MB_CASE_TITLE);

        return preg_replace_callback(
            '/\b(Ltda|Me|Epp|Sa|S\/A|S\.A\.?|Eireli)\b/u',
            fn ($m) => mb_strtoupper($m[0]) === 'LTDA' ? 'Ltda' : mb_strtoupper($m[0]),
            preg_replace_callback('/\b(De|Da|Do|Das|Dos|E)\b/u', fn ($m) => mb_strtolower($m[0]), $text)
        );
    }

    private function phone(string $raw): string
    {
        $digits = preg_replace('/\D/', '', $raw);

        return match (strlen($digits)) {
            10 => sprintf('(%s) %s-%s', substr($digits, 0, 2), substr($digits, 2, 4), substr($digits, 6)),
            11 => sprintf('(%s) %s-%s', substr($digits, 0, 2), substr($digits, 2, 5), substr($digits, 7)),
            default => $raw,
        };
    }
}
