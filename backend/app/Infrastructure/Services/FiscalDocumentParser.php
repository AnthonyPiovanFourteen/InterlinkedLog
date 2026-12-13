<?php

namespace App\Infrastructure\Services;

use App\Domain\Entities\FiscalDocument;
use DomainException;
use SimpleXMLElement;
use Throwable;

/**
 * Lê o XML já autorizado/protocolado da NF-e ou do CT-e e extrai o cabeçalho
 * necessário para o controle documental. Não valida assinatura nem substitui
 * o emissor fiscal: o arquivo é recebido pronto.
 */
class FiscalDocumentParser
{
    /** @return array<string, mixed> */
    public function parse(string $type, string $path): array
    {
        $xml = simplexml_load_file($path);
        if (! $xml instanceof SimpleXMLElement) {
            throw new DomainException('XML malformado');
        }

        $ns = $xml->getNamespaces(true);

        return match ($type) {
            FiscalDocument::TYPE_NFE => $this->parseNfe($xml, $ns),
            FiscalDocument::TYPE_CTE => $this->parseCte($xml, $ns),
            default => throw new DomainException('Tipo de documento fiscal inválido'),
        };
    }

    /** @param array<string, string> $ns */
    private function parseNfe(SimpleXMLElement $xml, array $ns): array
    {
        $nfe = $this->child($xml, 'NFe', $ns) ?? $xml;
        $inf = $this->child($nfe, 'infNFe', $ns);

        if (! $inf instanceof SimpleXMLElement) {
            throw new DomainException('XML não é uma NF-e válida (infNFe ausente)');
        }

        $key = $this->digits((string) ($inf['Id'] ?? ''));
        if (strlen($key) !== 44) {
            $key = $this->digits($this->extract($xml, 'protNFe/infProt/chNFe', $ns) ?? '');
        }
        if (strlen($key) !== 44) {
            throw new DomainException('Chave de acesso da NF-e não encontrada');
        }

        $detNodes = $inf->xpath('.//*[local-name()="det"]') ?: [];
        $itemCount = $detNodes !== [] ? count($detNodes) : null;

        return [
            'access_key' => $key,
            'series' => $this->extract($inf, 'ide/serie', $ns),
            'number' => $this->extract($inf, 'ide/nNF', $ns),
            'issued_at' => $this->date($this->extract($inf, 'ide/dhEmi', $ns)
                ?? $this->extract($inf, 'ide/dEmi', $ns)),
            'status' => $this->status($this->extract($xml, 'protNFe/infProt/cStat', $ns)),
            'issuer_cnpj' => $this->extract($inf, 'emit/CNPJ', $ns),
            'issuer_name' => $this->extract($inf, 'emit/xNome', $ns),
            'recipient_cnpj' => $this->extract($inf, 'dest/CNPJ', $ns),
            'recipient_name' => $this->extract($inf, 'dest/xNome', $ns),
            'total_value' => $this->money($this->extract($inf, 'total/ICMSTot/vNF', $ns)
                ?? $this->extract($inf, 'total/ICMSTot/vProd', $ns)),
            'weight' => $this->decimal($this->extract($inf, 'transp/vol/pesoB', $ns)),
            'volume' => null,
            'item_count' => $itemCount,
            'nfe_keys' => [],
        ];
    }

    /** @param array<string, string> $ns */
    private function parseCte(SimpleXMLElement $xml, array $ns): array
    {
        $cteProc = $this->child($xml, 'cteProc', $ns) ?? $xml;
        $cte = $this->child($cteProc, 'CTe', $ns) ?? $cteProc;
        $inf = $this->child($cte, 'infCte', $ns);

        if (! $inf instanceof SimpleXMLElement) {
            throw new DomainException('XML não é um CT-e válido (infCte ausente)');
        }

        $key = $this->digits((string) ($inf['Id'] ?? ''));
        if (strlen($key) !== 44) {
            $key = $this->digits($this->extract($xml, 'protCTe/infProt/chCTe', $ns) ?? '');
        }
        if (strlen($key) !== 44) {
            throw new DomainException('Chave de acesso do CT-e não encontrada');
        }

        $nfeKeys = [];
        $infDoc = $this->child($this->child($inf, 'infCTeNorm', $ns) ?? $inf, 'infDoc', $ns);
        $nfeNodes = $infDoc?->xpath('.//*[local-name()="infNFe"]') ?? [];
        foreach ($nfeNodes as $node) {
            $chave = $this->digits((string) ($this->child($node, 'chave', $ns) ?? ''));
            if (strlen($chave) === 44) {
                $nfeKeys[] = $chave;
            }
        }

        return [
            'access_key' => $key,
            'series' => $this->extract($inf, 'ide/serie', $ns),
            'number' => $this->extract($inf, 'ide/nCT', $ns),
            'issued_at' => $this->date($this->extract($inf, 'ide/dhEmi', $ns)
                ?? $this->extract($inf, 'ide/dEmi', $ns)),
            'status' => $this->status($this->extract($xml, 'protCTe/infProt/cStat', $ns)),
            'issuer_cnpj' => $this->extract($inf, 'emit/CNPJ', $ns),
            'issuer_name' => $this->extract($inf, 'emit/xNome', $ns),
            'recipient_cnpj' => $this->extract($inf, 'dest/CNPJ', $ns),
            'recipient_name' => $this->extract($inf, 'dest/xNome', $ns),
            'total_value' => $this->money($this->extract($inf, 'vPrest/vTPrest', $ns)
                ?? $this->extract($inf, 'vPrest/vRec', $ns)),
            'weight' => $this->decimal($this->extract($inf, 'infCTeNorm/infCarga/pesoB', $ns)),
            'volume' => null,
            'item_count' => $nfeKeys !== [] ? count($nfeKeys) : null,
            'nfe_keys' => $nfeKeys,
        ];
    }

    /** @param array<string, string> $ns */
    private function child(SimpleXMLElement $node, string $name, array $ns): ?SimpleXMLElement
    {
        if (isset($node->{$name})) {
            return $node->{$name};
        }

        $default = $ns[''] ?? null;
        if ($default !== null) {
            $children = $node->children($default);
            if (isset($children->{$name})) {
                return $children->{$name};
            }
        }

        return null;
    }

    /** @param array<string, string> $ns */
    private function extract(SimpleXMLElement $node, string $path, array $ns): ?string
    {
        $current = $node;
        foreach (explode('/', $path) as $part) {
            $current = $this->child($current, $part, $ns);
            if (! $current instanceof SimpleXMLElement) {
                return null;
            }
        }

        $value = trim((string) $current);

        return $value !== '' ? $value : null;
    }

    private function digits(string $value): string
    {
        return preg_replace('/\D/', '', $value) ?? '';
    }

    private function date(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        try {
            return (new \DateTimeImmutable($value))->format('Y-m-d H:i:s');
        } catch (Throwable) {
            return null;
        }
    }

    private function money(?string $value): ?float
    {
        return $value !== null ? round((float) $value, 2) : null;
    }

    private function decimal(?string $value): ?float
    {
        return $value !== null ? round((float) $value, 3) : null;
    }

    private function status(?string $cStat): string
    {
        return match ($cStat) {
            '100', '150' => FiscalDocument::STATUS_AUTHORIZED,
            '101', '151', '155' => FiscalDocument::STATUS_CANCELLED,
            '102' => FiscalDocument::STATUS_VOIDED,
            default => FiscalDocument::STATUS_UNKNOWN,
        };
    }
}
