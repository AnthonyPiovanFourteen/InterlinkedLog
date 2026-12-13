<?php

namespace App\Models;

use App\Models\Concerns\TenantScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * @property Carbon|null $issued_at
 */
class FiscalDocument extends Model
{
    use TenantScoped;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'company_id',
        'contract_id',
        'type',
        'access_key',
        'series',
        'number',
        'issued_at',
        'status',
        'issuer_cnpj',
        'issuer_name',
        'recipient_cnpj',
        'recipient_name',
        'total_value',
        'weight',
        'volume',
        'item_count',
        'nfe_keys',
        'xml_path',
        'xml_name',
        'notes',
        'uploaded_by',
    ];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'issued_at' => 'datetime',
            'total_value' => 'float',
            'weight' => 'float',
            'volume' => 'float',
            'item_count' => 'integer',
            'nfe_keys' => 'array',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
    }

    public function uploadedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }
}
