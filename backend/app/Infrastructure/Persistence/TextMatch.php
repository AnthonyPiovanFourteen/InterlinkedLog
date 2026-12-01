<?php

namespace App\Infrastructure\Persistence;

use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Database\Query\Grammars\PostgresGrammar;

/**
 * Comparação de texto sem diferenciar acento nem caixa.
 *
 * No PostgreSQL usa a função `immutable_unaccent` (migration
 * postgres_text_matching), a mesma do índice da rota. Nos demais drivers cai
 * no LIKE, que no MySQL já ignorava acento pela collation.
 */
class TextMatch
{
    /** Igualdade: "Marilia" casa com "Marília", "sao paulo" com "São Paulo". */
    public static function equals(EloquentBuilder|QueryBuilder $query, string $column, string $value): EloquentBuilder|QueryBuilder
    {
        $base = $query instanceof EloquentBuilder ? $query->getQuery() : $query;

        if ($base->getGrammar() instanceof PostgresGrammar) {
            return $query->whereRaw(
                'lower(immutable_unaccent('.$base->getGrammar()->wrap($column).')) = lower(immutable_unaccent(?))',
                [$value]
            );
        }

        return $query->where($column, 'like', $value);
    }

    /** Busca por trecho, para filtros de listagem. */
    public static function contains(EloquentBuilder|QueryBuilder $query, string $column, string $value, string $boolean = 'and'): EloquentBuilder|QueryBuilder
    {
        $base = $query instanceof EloquentBuilder ? $query->getQuery() : $query;
        $pattern = '%'.addcslashes($value, '%_\\').'%';

        if ($base->getGrammar() instanceof PostgresGrammar) {
            return $query->whereRaw(
                'immutable_unaccent('.$base->getGrammar()->wrap($column).') ilike immutable_unaccent(?)',
                [$pattern],
                $boolean
            );
        }

        return $query->where($column, 'like', $pattern, $boolean);
    }
}
