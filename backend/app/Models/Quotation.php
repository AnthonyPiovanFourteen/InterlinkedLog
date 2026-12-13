<?php

namespace App\Models;

use App\Models\Concerns\TenantScoped;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property Carbon|null $collection_date
 * @property-read Collection<int, QuotationResult> $results
 * @property-read Collection<int, QuotationItem> $items
 */
class Quotation extends Model
{
    use TenantScoped;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'company_id',
        'user_id',
        'quote_number',
        'nf_number',
        'sender_cnpj',
        'receiver_cnpj',
        'origin_cep',
        'destination_cep',
        'origin_city',
        'destination_city',
        'destination_state',
        'collection_date',
        'modal',
        'operation_type',
        'freight_condition',
        'origin_street',
        'origin_number',
        'origin_complement',
        'origin_district',
        'destination_street',
        'destination_number',
        'destination_complement',
        'destination_district',
        'weight',
        'boxes',
        'volume',
        'cargo_value',
        'cubage_factor',
        'cubage_weight',
        'billable_weight',
        'status',
        'valid_until',
    ];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'collection_date' => 'date',
            'cubage_factor' => 'float',
            'cubage_weight' => 'float',
            'billable_weight' => 'float',
        ];
    }

    public function results(): HasMany
    {
        return $this->hasMany(QuotationResult::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(QuotationItem::class)->orderBy('created_at');
    }
}
