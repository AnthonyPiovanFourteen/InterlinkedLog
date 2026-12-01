<?php

namespace App\Models;

use App\Models\Concerns\TenantScoped;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * @property Carbon|null $created_at
 */
class SupportMessage extends Model
{
    use TenantScoped;

    public $incrementing = false;

    protected $keyType = 'string';

    public const UPDATED_AT = null;

    protected $fillable = ['id', 'conversation_id', 'company_id', 'author', 'body', 'needs_reply', 'created_at'];

    protected function casts(): array
    {
        return [
            'id' => 'string',
            'needs_reply' => 'boolean',
        ];
    }
}
