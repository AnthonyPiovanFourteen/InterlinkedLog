<?php

namespace App\Domain\Entities;

class Carrier
{
    public function __construct(
        public readonly ?string $id,
        public readonly string $name,
        public readonly string $cnpj,
        public readonly string $originCity,
        public readonly string $originState,
        public readonly string $status,
        public readonly string $contactName = '',
        public readonly string $contactPhone = '',
        public readonly string $contactEmail = '',
        public readonly string $createdAt = '',
        public readonly string $updatedAt = '',
        public readonly string $legalName = '',
    ) {}

    /**
     * Chave do nome no cadastro único: sem acento, caixa, pontuação nem sufixo
     * societário. "BRASPRESS Transportes Urgentes Ltda." e "Braspress
     * Transportes Urgentes" são a mesma transportadora.
     */
    public static function nameKey(string $name): string
    {
        $ascii = strtr(mb_strtolower(trim($name)), [
            'á' => 'a', 'à' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a',
            'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
            'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i',
            'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o',
            'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
            'ç' => 'c', 'ñ' => 'n', '&' => ' e ',
        ]);

        $words = preg_split('/[^a-z0-9]+/', $ascii, -1, PREG_SPLIT_NO_EMPTY) ?: [];

        // Sufixo societário no fim não distingue empresa: tira enquanto houver.
        $suffixes = ['ltda', 'me', 'epp', 'eireli', 'sa', 's', 'a', 'cia'];
        while (count($words) > 1 && in_array(end($words), $suffixes, true)) {
            array_pop($words);
        }

        return implode(' ', $words);
    }

    /**
     * Um nome aparece inteiro, como palavras, dentro do outro: "Braspress" em
     * "Braspress Transportes Urgentes Ltda". Liga o cadastro do catálogo (sem
     * CNPJ) ao nome completo que vem da Receita.
     */
    public static function nameIsPartOf(string $name, string $other): bool
    {
        $a = self::nameKey($name);
        $b = self::nameKey($other);

        return $a !== '' && $b !== '' && str_contains(" {$b} ", " {$a} ");
    }

    public static function create(
        string $id,
        string $name,
        string $cnpj,
        string $originCity,
        string $originState,
        string $contactName = '',
        string $contactPhone = '',
        string $contactEmail = '',
        string $legalName = '',
    ): self {
        return new self(
            id: $id,
            name: $name,
            cnpj: $cnpj,
            originCity: $originCity,
            originState: $originState,
            status: CarrierStatus::ATIVA,
            contactName: $contactName,
            contactPhone: $contactPhone,
            contactEmail: $contactEmail,
            legalName: $legalName,
        );
    }
}
