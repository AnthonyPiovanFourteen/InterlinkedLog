<?php

namespace App\Models;

use App\Models\Concerns\TenantScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * @property Carbon|null $last_used_at
 */
class TrackingWebhookToken extends Model
{
    use TenantScoped;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'company_id',
        'token_hash',
        'last_used_at',
    ];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'last_used_at' => 'datetime',
        ];
    }
}
