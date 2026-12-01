<?php

namespace App\Infrastructure\Integrations;

/**
 * Proteção contra SSRF no webhook da empresa: a URL vem do admin de um
 * cliente, e é o servidor que faz a chamada. Sem esta checagem, "http://
 * postgres:5432", "http://169.254.169.254" (metadados da nuvem) ou qualquer
 * serviço da rede interna viraria alvo.
 *
 * Regras: HTTPS (HTTP só fora de produção), sem usuário/senha na URL, e TODOS
 * os IPs do host públicos. O IP conferido é devolvido para o envio fixá-lo na
 * conexão (CURLOPT_RESOLVE): o DNS não pode trocar de resposta entre a
 * checagem e o envio.
 */
class OutboundUrlGuard
{
    /** @var callable(string): string[] */
    private $resolver;

    public function __construct(?callable $resolver = null)
    {
        $this->resolver = $resolver ?? fn (string $host): array => self::dns($host);
    }

    /** @return array{host: string, port: int, ip: string}|null null quando a URL não pode ser chamada */
    public function resolve(?string $url): ?array
    {
        $parts = $url ? parse_url($url) : false;
        if (! is_array($parts) || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
            return null;
        }

        $scheme = strtolower($parts['scheme'] ?? '');
        $allowed = app()->environment('production') ? ['https'] : ['https', 'http'];
        if (! in_array($scheme, $allowed, true)) {
            return null;
        }

        $host = trim(strtolower($parts['host']), '[]');
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : ($this->resolver)($host);
        if ($ips === [] || array_filter($ips, fn (string $ip) => ! self::isPublic($ip)) !== []) {
            return null;
        }

        return [
            'host' => $host,
            'port' => (int) ($parts['port'] ?? ($scheme === 'https' ? 443 : 80)),
            'ip' => $ips[0],
        ];
    }

    public static function isPublic(string $ip): bool
    {
        $bytes = @inet_pton($ip);
        if ($bytes === false) {
            return false;
        }

        // IPv6 que carrega um IPv4 nos 4 últimos bytes (::ffff:a9fe:a9fe é
        // 169.254.169.254): vale a regra do IPv4 embutido. Cobre o mapeado
        // (::ffff:0:0/96), o compatível (::/96) e o NAT64 (64:ff9b::/96).
        if (strlen($bytes) === 16) {
            $prefix = substr($bytes, 0, 12);
            if (in_array($prefix, [str_repeat("\0", 10)."\xff\xff", str_repeat("\0", 12), "\x00\x64\xff\x9b".str_repeat("\0", 8)], true)) {
                return self::isPublic((string) inet_ntop(substr($bytes, 12)));
            }
        }

        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE | FILTER_FLAG_GLOBAL_RANGE) === false) {
            return false;
        }

        // CGNAT (100.64.0.0/10): a faixa global do PHP não exclui em todas as
        // versões.
        if (strlen($bytes) === 4) {
            $long = ip2long($ip);

            return ! ($long >= ip2long('100.64.0.0') && $long <= ip2long('100.127.255.255'));
        }

        return true;
    }

    /** @return string[] */
    private static function dns(string $host): array
    {
        $v4 = gethostbynamel($host) ?: [];
        $v6 = array_column(@dns_get_record($host, DNS_AAAA) ?: [], 'ipv6');

        return [...$v4, ...$v6];
    }
}
