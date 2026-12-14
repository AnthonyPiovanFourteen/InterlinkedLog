<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Company extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'name',
        'cnpj',
        'type',
        'phone',
        'email',
        'notification_email',
        'quotation_validity_days',
        'city',
        'uf',
        'webhook_url',
        'webhook_secret',
    ];

    protected $hidden = ['webhook_secret'];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'webhook_secret' => 'encrypted',
        ];
    }

    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }
}
