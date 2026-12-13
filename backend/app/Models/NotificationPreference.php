<?php

namespace App\Models;

use App\Models\Concerns\TenantScoped;
use Illuminate\Database\Eloquent\Model;

class NotificationPreference extends Model
{
    use TenantScoped;

    public $incrementing = false;

    protected $primaryKey = 'company_id';

    protected $keyType = 'string';

    protected $fillable = [
        'company_id',
        'tracking_in_app',
        'tracking_email',
        'delivery_in_app',
        'delivery_email',
        'delay_in_app',
        'delay_email',
        'pod_in_app',
        'pod_email',
    ];

    protected function casts(): array
    {
        return [
            'company_id' => 'string',
            'tracking_in_app' => 'boolean',
            'tracking_email' => 'boolean',
            'delivery_in_app' => 'boolean',
            'delivery_email' => 'boolean',
            'delay_in_app' => 'boolean',
            'delay_email' => 'boolean',
            'pod_in_app' => 'boolean',
            'pod_email' => 'boolean',
        ];
    }
}
