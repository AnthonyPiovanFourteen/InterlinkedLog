<?php

namespace App\Domain\Entities;

/**
 * CNPJ como identidade da transportadora no cadastro único.
 *
 * Aceita o formato numérico e o alfanumérico (IN RFB 2.229/2024, emitido a
 * partir de julho de 2026): 12 posições de 0-9/A-Z e dois dígitos
 * verificadores numéricos. O cálculo é o mesmo módulo 11 de sempre, com cada
 * caractere valendo o código ASCII menos 48 — para os dígitos dá o próprio
 * número, então o CNPJ numérico antigo continua válido sem caso especial.
 */
class Cnpj
{
    /** Só os 14 caracteres significativos, em maiúsculas ("11.222.333/0001-81" → "11222333000181"). */
    public static function normalize(string $cnpj): string
    {
        return preg_replace('/[^0-9A-Z]/', '', strtoupper($cnpj)) ?? '';
    }

    public static function isValid(string $cnpj): bool
    {
        $value = self::normalize($cnpj);

        if (! preg_match('/^[0-9A-Z]{12}[0-9]{2}$/', $value)) {
            return false;
        }

        // Todos os caracteres iguais passa no módulo 11, mas não é CNPJ.
        if (preg_match('/^(.)\1{13}$/', $value)) {
            return false;
        }

        $base = substr($value, 0, 12);
        $first = self::checkDigit($base);
        $second = self::checkDigit($base.$first);

        return substr($value, 12) === $first.$second;
    }

    /** Máscara de exibição: XX.XXX.XXX/XXXX-DV. */
    public static function format(string $cnpj): string
    {
        $value = self::normalize($cnpj);

        if (strlen($value) !== 14) {
            return trim($cnpj);
        }

        return substr($value, 0, 2).'.'.substr($value, 2, 3).'.'.substr($value, 5, 3)
            .'/'.substr($value, 8, 4).'-'.substr($value, 12, 2);
    }

    private static function checkDigit(string $base): string
    {
        $weights = strlen($base) === 12
            ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
            : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

        $sum = 0;
        foreach (str_split($base) as $i => $char) {
            $sum += (ord($char) - 48) * $weights[$i];
        }

        $rest = $sum % 11;

        return (string) ($rest < 2 ? 0 : 11 - $rest);
    }
}
