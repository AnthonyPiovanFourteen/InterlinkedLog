<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CarrierInvoiceItem extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'carrier_invoice_id',
        'contract_id',
        'nf_number',
        'cte_number',
        'calculated_value',
        'charged_value',
        'approved_value',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'calculated_value' => 'float',
            'charged_value' => 'float',
            'approved_value' => 'float',
        ];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(CarrierInvoice::class, 'carrier_invoice_id');
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
    }
}
