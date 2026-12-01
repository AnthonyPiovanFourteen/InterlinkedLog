<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Sem escopo de tenant: só é lido a partir da conversa, que já é do tenant.
 *
 * @property string $conversation_id
 * @property string $role
 * @property array $content
 */
class SupportAiTurn extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = ['conversation_id', 'role', 'content'];

    protected function casts(): array
    {
        return [
            'content' => 'array',
        ];
    }
}
