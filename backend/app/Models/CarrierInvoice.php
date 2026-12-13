<?php

namespace App\Models;

use App\Models\Concerns\TenantScoped;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property Carbon $issued_at
 * @property Carbon $due_date
 * @property Carbon $original_due_date
 * @property Carbon|null $approved_at
 * @property Carbon|null $paid_at
 * @property Carbon|null $cancelled_at
 * @property-read Carrier $carrier
 * @property-read Collection<int, CarrierInvoiceItem> $items
 * @property-read Collection<int, CarrierInvoicePayment> $payments
 */
class CarrierInvoice extends Model
{
    use TenantScoped;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'company_id',
        'carrier_id',
        'carrier_name',
        'invoice_number',
        'series',
        'issued_at',
        'due_date',
        'original_due_date',
        'charged_total',
        'calculated_total',
        'approved_total',
        'paid_total',
        'status',
        'payment_method',
        'notes',
        'status_reason',
        'attachment_path',
        'attachment_name',
        'approved_at',
        'approved_by',
        'paid_at',
        'cancelled_at',
    ];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'issued_at' => 'date',
            'due_date' => 'date',
            'original_due_date' => 'date',
            'charged_total' => 'float',
            'calculated_total' => 'float',
            'approved_total' => 'float',
            'paid_total' => 'float',
            'approved_at' => 'datetime',
            'paid_at' => 'datetime',
            'cancelled_at' => 'datetime',
        ];
    }

    public function carrier(): BelongsTo
    {
        return $this->belongsTo(Carrier::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(CarrierInvoiceItem::class)->orderBy('created_at');
    }

    public function payments(): HasMany
    {
        return $this->hasMany(CarrierInvoicePayment::class)->orderBy('paid_at');
    }
}
