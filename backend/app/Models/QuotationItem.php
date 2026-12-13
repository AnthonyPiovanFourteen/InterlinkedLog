<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class QuotationItem extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'quotation_id',
        'description',
        'product_code',
        'product_class',
        'quantity',
        'unit_value',
        'weight',
        'volume',
        'width',
        'height',
        'depth',
        'cubage_weight',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'quantity' => 'float',
            'unit_value' => 'float',
            'weight' => 'float',
            'volume' => 'float',
            'width' => 'float',
            'height' => 'float',
            'depth' => 'float',
            'cubage_weight' => 'float',
        ];
    }

    public function quotation(): BelongsTo
    {
        return $this->belongsTo(Quotation::class);
    }
}
